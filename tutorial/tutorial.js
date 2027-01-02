/* MAOMAO interactive guide.
 * Keep GUIDE_UPDATES in sync with every merged feature release.
 * Only label a feature verified after real browser/device acceptance.
 */
(function () {
  'use strict';

  // Reader-facing edition is NOT a software release number.
  var GUIDE_VERSION = '2026.11 · 阅读版';
  var STORAGE_KEY = 'maomao_tutorial_progress_v1';

  // Only explicitly approved, publicly released versions belong here.
  // Do not automatically promote PR numbers, QA patches, personal test notes,
  // or unverified preview features to a product release announcement.
  // Format: {version:'1.0.0', date:'YYYY-MM-DD', approved:true,
  //          status:'published', title:'...', highlights:['...']}.
  var OFFICIAL_RELEASE_NOTES = [];
  var PUBLISHED_BETA_NOTES = [
    {date: '2026-12-31 13:33', title: '内测更新 · 聊天与流畅度', text: '角色可以看见你刚发的表情和图片，拍一拍按实际顺序显示，引号内的空行不再错误拆分气泡。修复聊天图片有时显示空白，减少聊天首页字体重复加载，优化工作台返回桌面及图标读取。'},
    {date: '2026-12-30 21:40', title: '内测更新 · 咖啡馆', text: '修复进入咖啡馆时底部导航栏浮起或重叠的问题。'},
    {date: '2026-12-30 02:07', title: '内测更新 · 聊天翻译', text: '角色连续发送多条外语或方言时，逐条自动翻译，普通话不重复翻译。修复刷新聊天时重复恢复整段消息的问题，已完成的译文保留。'},
    {date: '2026-12-29 19:11', title: '内测更新 · 群相册', text: '修复群相册显示演示图片的问题，现在可以查看当前群聊实际发送的图片和文件。选择图片可发送到当前群聊，不会混入其他群的记录。补充群相册使用教程。'},
    {date: '2026-12-29 16:50', title: '内测更新 · 日记与聊天封面', text: '日记首页日期跟随手机当天日期，旧日记不受影响。聊天首页封面可以直接选择相册图片，取消更换会保留原图。优化聊天与桌面切换及长列表加载，保留原界面设计。同步更新使用教程。'},
    {date: '2026-12-29 14:45', title: '内测更新 · 字体管理', text: '字体管理支持同时上传并保存多款字体，点击名称随时切换。恢复初始字体不会清空字体库，点击×可以单独删除不需要的字体。字号调整保存后全局生效，阅读页独立字号不受影响。同步补充了字体管理使用教程。'},
    {date: '2026-12-29 12:37', title: '内测更新 · 聊天与设置流畅度', text: '优化聊天页面切换，减少未打开页面造成的额外卡顿。优化进入设置、切换设置页面及返回桌面的流畅度，原界面设计不变。同步更新说明。'},
    {date: '2026-12-29 10:10', title: '内测更新 · 聊天与体验优化', text: '修复朋友圈和群聊资料更新不及时、字体大小被旧设置覆盖的问题。收藏和黑名单封面更换失败时保留原图。角色心声不再误当成普通聊天消息发出。更新公告日期只显示一次。移除梦旅页面的颗粒纹理，优化进入速度。'},
    {date: '2026-12-29 08:19', title: '内测更新 · 记忆空间与角色消息', text: '记忆空间的角色名字与索引拉开间距。修复同一账号在其他页面更新角色资料时预览没有及时刷新，以及修改主动联系或追问设置后当前页面没有及时检查的问题。静默时段和发送间隔保持有效。同步补充消息重试、翻译、记忆和手动回复的使用说明。'},
    {date: '2026-12-29 04:15', title: '内测更新 · 聊天回复与翻译', text: '回复失败时，可以点原消息旁的感叹号重试。停止生成后，不会再冒出迟到的回复。中文消息不会自动翻译，想看英文时可以手动翻译。'}
  ];

  // Task/PR change history is separate from official product release notes.
  // A QA-pending entry documents the guide update without claiming phone acceptance.
  var GUIDE_UPDATES = [
    {
      date: '2027-01-01', pr: 773, taskId: 'MAO-COUPLE-BACKUP-0101',
      guideIds: ['other-apps'], title: '情侣空间照片与日期', status: 'qa-pending',
      highlights: ['整机备份包含情侣空间的两张照片。绑定后，设置在一起的日期和纪念日即可查看相处天数和倒计时。']
    },
    {
      date: '2027-01-01', pr: 772, taskId: 'MAO-LIBRARY-READ-0101',
      guideIds: ['other-apps'], title: '书库与段评', status: 'qa-pending',
      highlights: ['提示未能完整读取时，请先关闭其他阅读页面再重新打开。仍可查看已读取的资料。']
    },
    {
      date: '2027-01-01', pr: 771, taskId: 'MAO-CHECKS-FANWAI-0101',
      guideIds: ['other-apps'], title: '番外记录', status: 'qa-pending',
      highlights: ['中断后从目录重新打开番外，核对内容后再继续。保存失败时请先保留原文。']
    },
    {
      date: '2027-01-01', pr: 769, taskId: 'MAO-ACCOUNT-PAIR-0101',
      guideIds: ['other-apps'], title: '账号与云端设置', status: 'qa-pending',
      highlights: ['修改密码需要核对当前密码。配对时请在有效期内使用完整配对码，切换角色后等作息读取完成再保存。']
    },
    {
      date: '2027-01-01', pr: 768, taskId: 'MAO-MEMORY-ROUTES-0101',
      guideIds: ['other-apps'], title: '记忆与聊天入口', status: 'qa-pending',
      highlights: ['管理同日回忆时可以逐条编辑。旧聊天链接会带着原会话编号跳转到现行页面。']
    },
    {
      date: '2027-01-01', pr: 746, taskId: 'MAO-746-MEMORY',
      guideIds: ['memory'], title: '同日记忆管理', status: 'qa-pending',
      highlights: ['管理同一天的回忆时，先看清原文和条数。只想删其中一条，请到记忆列表里单独操作。']
    },
    {
      date: '2027-01-01', pr: 766, taskId: 'MAO-SMALL-REPAIRS-0101',
      guideIds: ['other-apps'], title: '表情、旅行与游戏入口', status: 'qa-pending',
      highlights: ['表情库内返回会先回到库列表。旅行搜索支持连续输入和清除。请从游戏大厅继续现有存档。']
    },
    {
      date: '2027-01-01', pr: 754, taskId: 'GAME-MAINTENANCE-RETIRE-0101',
      guideIds: ['other-apps'], title: '游戏大厅 · 历史调试入口清理', status: 'qa-pending',
      highlights: ['移除历史调试页面，避免误打开导致案件存档或缓存被修改；正常游戏大厅入口和现有存档保持不变。']
    },
    {
      date: '2027-01-01', pr: 753, taskId: 'TRAVEL-SEARCH-INPUT-0101',
      guideIds: ['other-apps'], title: '触梦旅行 · 搜索', status: 'qa-pending',
      highlights: ['搜索目的地可以连续输入，也可以在搜索后直接清除或切换分类，不会卡在第一字。']
    },
    {
      date: '2027-01-01', pr: 755, taskId: 'STICKER-DELETE-SAFETY-0101',
      guideIds: ['stickers'], title: '表情包 · 删除保护', status: 'qa-pending',
      highlights: ['删除表情或表情库时，若保存失败会提示并保留原图片；其他库仍使用的图片不会一并删除。']
    },
    {
      date: '2027-01-01', pr: 765, taskId: 'MAO-IOS-FOCUS-0101',
      guideIds: ['other-apps'], title: '桌面与输入', status: 'qa-pending',
      highlights: ['在苹果设备上，小字号输入框会使用较大的输入字号。桌面拖动、翻页和启动应用结束后，仍可用双指缩放。']
    },
    {
      date: '2027-01-01', pr: 764, taskId: 'MAO-TAKEOUT-FEE-0101',
      guideIds: ['other-apps'], title: '外卖 · 核对配送费', status: 'qa-pending',
      highlights: ['结算时查看菜品小计和配送费。深夜烧烤摊每单配送费为3元，代付卡片显示含配送费的总金额。']
    },
    {
      date: '2027-01-01', pr: 763, taskId: 'MAO-WALLET-CANVAS-0101',
      guideIds: ['other-apps'], title: '钱包与商店', status: 'qa-pending',
      highlights: ['亲属卡页面上方显示“钱包 / 权益”和“专属权益”。手机和平板上，滚动到底仍保持原页面底色。']
    },
    {
      date: '2027-01-01', pr: 762, taskId: 'MAO-ROLE-HISTORY-0101',
      guideIds: ['chat-settings'], title: '聊天 · 删除角色后的记录保护', status: 'qa-pending',
      highlights: ['新建角色时如果编号仍关联旧记录，会停止创建并提示。角色删除后，正在等待保存的普通回复不会写回。']
    },
    {
      date: '2027-01-01', pr: 761, taskId: 'MAO-RETRY-LOCK-0101',
      guideIds: ['chat-settings'], title: '聊天 · 多页面重试', status: 'qa-pending',
      highlights: ['多个页面同时重试同一条失败消息时，只允许一个页面发送请求。回复保存成功后，其他页面不能再次重试这条消息。']
    },
    {
      date: '2027-01-01', pr: 760, taskId: 'MAO-CHAT-REPLAY-0101',
      guideIds: ['chat-settings'], title: '聊天 · 重玩原回复', status: 'qa-pending',
      highlights: ['重玩时只带入原回复之前的聊天，群聊仍由原成员回答。新回复保留原位置，重玩期间记录变化会停止替换。']
    },
    {
      date: '2027-01-01', pr: 759, taskId: 'MAO-GROUP-MENTIONS-0101',
      guideIds: ['chat-settings'], title: '群聊 · 点名', status: 'qa-pending',
      highlights: ['在群聊输入 @ 后从列表选人，同名成员也能分开。一次最多点名三人，超过时会保留草稿并提醒你分开发送。']
    },
    {
      date: '2027-01-01', pr: 758, taskId: 'MAO-WALLET-ROLE-0101',
      guideIds: ['other-apps'], title: '钱包 · 角色账本', status: 'qa-pending',
      highlights: ['从查手机打开钱包时，余额、账单和银行卡按角色分开。无法确认角色时，请返回后重试。']
    },
    {
      date: '2027-01-01', pr: 748, taskId: 'MAO-748-RESTORE',
      guideIds: ['backup-integrity'], title: '恢复前核对本机记录', status: 'qa-pending',
      highlights: ['恢复前请暂停在其他页面编辑，遇到旧聊天、旧记忆冲突请核对备份。']
    },
    {
      date: '2027-01-01', pr: 756, taskId: 'FRIEND-SCAN-ENTRY-0101',
      guideIds: ['chat-list-actions'], title: '聊天 · 扫一扫', status: 'qa-pending',
      highlights: ['聊天首页的添加菜单及侧栏快捷功能均可进入真实好友扫码页；未能确认当前账号时不会进入。']
    },
    {
      date: '2027-01-01', pr: 757, taskId: 'ACCOUNT-SESSION-RECOVERY-0101',
      guideIds: ['account-qa'], title: '账号 · 连接恢复', status: 'qa-pending',
      highlights: ['连接暂时异常时先保护账号资料，在线前台短间隔自动重试两次；确认同一账号仍有效才恢复，账号停用仍会阻止进入。']
    },
    {
      date: '2027-01-01', pr: 752, taskId: 'GROUP-SPEAKER-ELIGIBILITY-0101',
      guideIds: ['chat-settings'], title: '群聊 · 发言资格', status: 'qa-pending',
      highlights: ['群聊不会让已删除、拉黑或禁言的角色继续发言。点名不可发言的角色时会提示核对成员，不会擅自让其他角色替答。']
    },
    {
      date: '2027-01-01', pr: 745, taskId: 'PERSONAL-MASK-PARTITION-0101',
      guideIds: ['personal-mask-0101','chat-tools-settings','backup-integrity'], title: '个人资料与独立面具', status: 'qa-pending',
      highlights: ['聊天的我的右上角统一编辑个人资料和本人设定；首次切换时确认原聊天资料归属，新面具独立保存角色、聊天、记忆和媒体，切换后重新进入聊天首页。备份只操作当前面具。']
    },
    {
      date: '2027-01-01', pr: 742, taskId: 'R34-LOCAL-MOMENTS-741',
      guideIds: ['chat-list-actions', 'forum-moments'], title: '聊天 · 朋友圈同页切换', status: 'qa-pending',
      highlights: ['点击聊天底部朋友圈即可在当前页切换；点赞、评论、回复、图片、动态照片及原发布入口保留，未发文字评论返回后还可继续编辑。']
    },
    {
      date: '2027-01-01', pr: 741, taskId: 'R34-LOCAL-ME-740',
      guideIds: ['chat-list-actions'], title: '聊天 · 我的同页切换', status: 'qa-pending',
      highlights: ['从聊天底部点击我的即可在当前页面切换；个人资料、拍一拍设置、灰度开关和原个人功能保持原操作，编辑后返回会刷新资料。']
    },
    {
      date: '2027-01-01', pr: 749, taskId: 'MAO-749-TOOLS',
      guideIds: ['fanwai-story-qa'], title: '番外保存与中断', status: 'qa-pending',
      highlights: ['中途离开番外后，重新打开时请核对已保存的内容。']
    },
    {
      date: '2026-12-31', pr: 740, taskId: 'R34-LOCAL-CONTACTS-736',
      guideIds: ['chat-list-actions'], title: '聊天 · 通讯录同页切换', status: 'qa-pending',
      highlights: ['从聊天底部点击通讯录可直接在当前页面切换，返回聊天会同步角色名称、置顶和未读状态；原资料、群聊、添加角色入口保留。']
    },
    {
      date: '2027-01-01', pr: 750, taskId: 'MAO-750-CLOUD',
      guideIds: ['role-contact'], title: '云端作息与配对', status: 'qa-pending',
      highlights: ['切换角色后等作息读取完成再保存。新设备配对码只在倒计时内有效，请勿转发给他人。']
    },
    {
      date: '2026-12-31', pr: 736, taskId: 'CHAT-TAB-LATENCY-1231',
      guideIds: ['chat-list-actions', 'forum-moments'], title: '聊天 · 标签切换流畅度', status: 'qa-pending',
      highlights: ['减少朋友圈和我的页面切换时重复读取及布局工作，操作方式不变。']
    },
    {
      date: '2027-01-01', pr: 751, taskId: 'MAO-751-ACCOUNT',
      guideIds: ['account-qa'], title: '修改密码', status: 'qa-pending',
      highlights: ['新密码需要 10–128 位，修改前请核对当前密码。']
    },
    {
      date: '2026-12-31', pr: 686, taskId: 'GAME-CODE-STORY-1231',
      guideIds: ['other-apps'], title: '游戏大厅 · 密码与自制剧本', status: 'qa-pending',
      highlights: ['破解密码时可切换3、4、5位难度；自制剧本新增和删除场景后，选项可选择实际存在的目标场景。']
    },
    {
      date: '2026-12-31', pr: 735, taskId: 'DESKTOP-FREE-ON-729',
      guideIds: ['desktop'], title: '桌面 · 自由摆放', status: 'qa-pending',
      highlights: ['长按桌面空白处，在摆放方式里选择自由摆放，可以留出空位。切回自动补位后，图标会按顺序排紧。']
    },
    {
      date: '2026-12-31', pr: 729, taskId: 'ACCOUNT-PASS-720-ON-726',
      guideIds: ['role-contact', 'backup-integrity'], title: '账号安全 · 断网复网补同步', status: 'qa-pending',
      highlights: ['断网后重新连网并确认账号有效时，自动补同步云端消息，无需重复点同步；禁用账号不会恢复。']
    },
    {
      date: '2026-12-31', pr: 733, taskId: 'RETIRED-ROUTES-ON-729',
      guideIds: ['role-contact', 'forum-moments'], title: '通讯录与朋友圈 · 入口整理', status: 'qa-pending',
      highlights: ['从已有聊天导航进入通讯录或朋友圈即可。通过以前保存的入口也会打开当前界面，原有联系人、动态和聊天记录保持不变。']
    },
    {
      date: '2026-12-31', pr: 724, taskId: 'CHAT-FONT-FIX-1231',
      guideIds: ['font-library-1229', 'chat-list-actions'], title: '聊天 · 表情图片与字体加载', status: 'qa-pending',
      highlights: ['角色能看见你刚发的表情和图片并自然回应，拍一拍按真实顺序显示，带空行的引用不再被拆开。聊天首页字体只加载一次，进入聊天不再反复闪烁。']
    },
    {
      date: '2026-12-30', pr: 713, taskId: 'FIX705-QUEUE-1230',
      guideIds: ['other-apps'], title: '组装候选 · 足迹与队列修复', status: 'qa-pending',
      highlights: ['足迹图片保存、角色库输入框展开、音乐搜索、商店颜色、桌面回原页与游戏人设修复组装为同一候选，待验收后发布。']
    },
    {
      date: '2026-12-30', pr: 711, taskId: 'GAMES-PERSONA-1230',
      guideIds: ['other-apps'], title: '游戏大厅 · 角色按人设', status: 'qa-pending',
      highlights: ['游戏大厅里角色说话、吐槽和胜负反应会按各自人设与聊天语气来，侦探小队每位队员按自己的人设发言，不再串话。']
    },
    {
      date: '2026-12-30', pr: 710, taskId: 'DESKTOP-PAGE-RESTORE-1230',
      guideIds: ['other-apps'], title: '桌面 · 返回原页', status: 'qa-pending',
      highlights: ['在桌面第二页或第三页打开应用，退出后仍回到原来那一页，不再跳回第一页；重新打开应用也保持上次停留的桌面页。']
    },
    {
      date: '2026-12-30', pr: 709, taskId: 'SHOP-BG-LAYER-1230',
      guideIds: ['other-apps'], title: '商店 · 界面颜色', status: 'qa-pending',
      highlights: ['商店、店铺管理和记账页面上下背景颜色一致，不再出现白色断层。']
    },
    {
      date: '2026-12-30', pr: 707, taskId: 'MUSIC-SEARCH-SHIFT-1230',
      guideIds: ['other-apps'], title: '音乐 · 搜索回车', status: 'qa-pending',
      highlights: ['音乐搜索按回车后页面不再上移，播放条和底栏保持在原位。']
    },
    {
      date: '2026-12-30', pr: 706, taskId: 'CHARACTER-TEXTAREA-EXPAND-1230',
      guideIds: ['other-apps'], title: '角色库 · 输入框展开', status: 'qa-pending',
      highlights: ['人设设定、聊天语气、固定外貌描述和画风关键词四个输入框可拖动手柄调整高度，也可点展开/收起切换。']
    },
    {
      date: '2026-12-30', pr: 705, taskId: 'FOOTPRINT-PHOTO-PERSIST-1230',
      guideIds: ['other-apps'], title: '角色足迹 · 图片保存', status: 'qa-pending',
      highlights: ['足迹会记住上次选中的角色，重新进入仍显示该角色的头图和详情照片，不必反复上传；照片恢复失败时会提示并可重试或重新上传。']
    },
    {
      date: '2026-12-30', pr: 701, taskId: 'DATE-OWN-MESSAGE-ACTIONS-1230',
      guideIds: ['chat-offline-scene'], title: '赴约 · 本人消息操作', status: 'qa-pending',
      highlights: ['长按自己发出的剧情消息可删除或撤回；撤回会把原文放回输入框，方便修改，不会自动发送。']
    },
    {
      date: '2026-12-30', pr: 700, taskId: 'CHAT-FILE-LEGACY-UTF8-1230',
      guideIds: ['group-album-1229'], title: '聊天文件 · 旧文件大小', status: 'qa-pending',
      highlights: ['已有文本文件气泡和详情按实际下载大小显示，旧记录和下载正文保留，未知大小显示为未知。']
    },
    {
      date: '2026-12-30', pr: 699, taskId: 'CHAT-FILE-WRITER-UTF8-1230',
      guideIds: ['group-album-1229'], title: '聊天文件 · 新建文本', status: 'qa-pending',
      highlights: ['新建文本文件发送时保存实际下载字节数，中文与表情不会少算，文件正文保持不变。']
    },
    {
      date: '2026-12-30', pr: 697, taskId: 'GROUP-AUTOTALK-COPY-1230',
      guideIds: ['chat-settings'], title: '群聊 · 自动接话次数', status: 'qa-pending',
      highlights: ['在群聊设置的互动选项里可以设置追加回复次数。点名也有上限，算上第一次，每轮最多回复三次。']
    },
    {
      date: '2026-12-30', pr: 696, taskId: 'CHAT-SWITCH-LABELS-1230',
      guideIds: ['chat-settings'], title: '对话设置 · 开关显示', status: 'qa-pending',
      highlights: ['进入对话设置或群聊设置，常用开关显示开或关，点一下即可切换。']
    },
    {
      date: '2026-12-30', pr: 695, taskId: 'VOICE-QA-RELIABILITY-1230',
      guideIds: ['chat-history-recovery'], title: '聊天 · 语音消息保存', status: 'qa-pending',
      highlights: ['打开聊天底部加号的语音入口，设置时长并输入文字，确认后等待发送完成。保存失败时保留原时长和文字，可以再次点击发送。']
    },
    {date: '2026-12-30', pr: 694, taskId: 'TRANSLATION-RECOVERY-1230', guideIds: ['cantonese-translation-1229'], title: '聊天 · 多条方言与刷新恢复', status: 'published', highlights: ['角色连续发送多条外语或方言时，逐条识别并翻译，原文保留；刷新后已完成的译文仍显示，不再重复恢复或重复翻译。']},
    {date: '2026-12-29', pr: 690, taskId: 'ENVELOPE-FOOTPRINT-GAMES-1229', guideIds: ['other-apps'], title: '信封阅读、足迹与游戏体验', status: 'qa-pending', highlights: ['信封支持展开和逐页阅读，角色足迹支持查看详情及保存头图。侦探社调查进度和未提交问题可在当前账号与角色下恢复；从游戏结束页点跟TA聊聊会把本局话题带入聊天输入框，不自动发送。']},
    {date: '2026-12-29', pr: 689, taskId: 'ENVELOPE-FOOTPRINT-1229', guideIds: ['other-apps'], title: '信封阅读与角色足迹', status: 'qa-pending', highlights: ['点信封打开信纸，长信轻触纸面两侧或左右滑动逐页阅读。角色足迹可点击记录查看详情，点顶部图片选择本机照片，保存失败时保留原图。']},
    {date: '2026-12-29', pr: 687, taskId: 'CANTONESE-TRANSLATION-1229', guideIds: ['cantonese-translation-1229'], title: '聊天 · 方言自动翻译', status: 'qa-pending', highlights: ['角色发外语或识别到明确方言口语（例如粤语、川渝话）时，聊天在原文下方自动显示普通话译文。原文始终保留，长按菜单与原来一样。原本的普通话和普通话混品牌词不会自动翻译；无法判断的方言保留原文。翻译使用你已配置的模型。']},
    {date: '2026-12-29', pr: 681, taskId: 'GROUP-IMAGE-ARCHIVE-1229', guideIds: ['group-album-1229'], title: '群相册 · 查看群聊图片与文件', status: 'published', highlights: ['进入群聊，打开对话设置，在「归档」点「群相册」。这里只显示当前群聊中可以查看的图片和文件，点图片查看原图。点添加图片并确认后，会将图片发送到当前群聊。']},
    {
      date: '2026-12-29', pr: 680, taskId: 'DIARY-COVER-NAVIGATION-1229',
      guideIds: ['other-apps', 'chat-list-actions', 'desktop'],
      title: '日记日期、聊天封面与桌面返回', status: 'published',
      highlights: ['日记首页日期按设备当天更新，原日记按原日期保存。聊天首页默认浅灰封面，点封面直达本机选图，取消不改变原图。返回桌面和大型聊天列表减少重复渲染，实际真机速度仍需验证。']
    },
    {
      date: '2026-12-29', pr: 678, taskId: 'FONT-LIBRARY-GLOBAL-SIZE-1229',
      guideIds: ['font-library-1229'],
      title: '字体管理 · 切换字体与调整字号', status: 'published',
      highlights: ['保存多个字体，按名称切换或单独删除。恢复初始字体保留字体库，保存全局字号不改变阅读页的独立字号。']
    },
    {
      date: '2026-12-29', pr: 677, taskId: 'MAO-MOBILE-QA-TIMERS-1229',
      guideIds: ['desktop', 'chat-settings'],
      title: '聊天与设置 · 进入与切换速度', status: 'qa-pending',
      highlights: ['减少聊天和设置未显示页面的布局开销，保留原有界面、输入和返回操作。']
    },
    {
      date: '2026-12-29', pr: 675, taskId: 'MAO-CHAT-SETTINGS-1229',
      guideIds: ['forum-moments', 'chat-list-actions', 'reply-bubbles', 'chat-style'],
      title: '聊天与设置', status: 'qa-pending',
      highlights: ['同一账号在另一个页面更新朋友圈、群资料或置顶状态，聊天侧栏或群资料页会跟着刷新。', '其他页面已改字号时，旧页面会提示重新打开字体管理，避免覆盖新字号。', '收藏和黑名单更换封面时，图片处理结果为空会保留原图。', '标为「角色心声」或「角色心聲」的独白不会多发成一条聊天消息。']
    },
    {
      date: '2026-12-29', pr: 674, taskId: 'MAO-INDEX-CONTACT-1229',
      guideIds: ['memory', 'chat-settings'],
      title: '记忆空间与角色消息', status: 'qa-pending',
      highlights: ['记忆空间里的 INDEX 往下挪了一点，和角色名字之间留出了空隙。', '开启云端角色消息预览后，在同一账号的另一个标签页修改角色资料，预览也会跟着更新。', '在另一个标签页开启主动联系或追问后，当前页会及时检查是否可以发送。静默时段和发送间隔仍然有效。']
    },
    {
      date: '2026-12-29', pr: 673, taskId: 'MAO-QA-MUSE-BUGS-1229-DATE-SYNC',
      guideIds: ['chat-history-recovery', 'desktop', 'chat-settings'],
      title: '聊天与桌面体验', status: 'qa-pending',
      highlights: ['回复失败时可以重试，停止生成后不再冒出迟到的回复。', '手动翻译与自动翻译分开，中文不会自动翻译。', '聊天页面减少不必要的加载，返回桌面更顺畅。']
    },
    {
      date: '2026-12-28', pr: 663, taskId: 'MAO-WEBKIT-NAV-PERF',
      guideIds: ['desktop'],
      title: '桌面 · 返回速度优化', status: 'qa-pending',
      highlights: ['从应用返回桌面更快可点；图标外观与毛玻璃效果不变，半透明图标的玻璃模糊在桌面可交互后随即落定。']
    },
    {
      date: '2026-12-28', pr: 661, taskId: 'MAO-MUSE-CORE-1228',
      guideIds: ['chat-history-recovery'],
      title: '聊天失败可重试', status: 'qa-pending',
      highlights: ['回复失败时可以重新发送，不再无声消失。', '停止生成后，迟到的回复不会再冒出来。', '聊天设置保存失败时会明确提示。']
    },
    {
      date: '2026-12-28', pr: 660, taskId: 'MAO-HANDOFF-C1-1228',
      guideIds: ['chat-history-recovery', 'backup-integrity'],
      title: '停止回复和备份检查', status: 'qa-pending',
      highlights: ['生成中可点 STOP，停止当前会话的回复。', '恢复带校验和的新备份前会检查文件内容。']
    },
    {date:'2026-12-27',taskId:'BETA-ROLE-REPLY-TIMING',guideIds:['app-chat'],title:'21:40 · 单聊回复时机',status:'qa-pending',highlights:['单聊右上角 MENU → 对话设置 → 消息偏好 → 回复时机。默认「每条回复」。选「手动续写」后，可以连续点 SEND 发普通文字，每条都会出现在聊天里；说完再点输入框右侧 GEN，角色才会结合这一批一起回答。也可选「累计 2–5 条」自动回一次，不想凑满时直接点 GEN。设置仅对当前角色有效，刷新不丢待回复文字；出错可再点 GEN，不要重发原文。一批太长超出模型容量时会提示并保留原文，不会悄悄丢掉前几条。撤回的文字不计数，切换模式不会自己触发生成。单独开启的云端主动消息、明确的红包或通话指令不是普通文字回复。']},
    {date:'2026-12-25',taskId:'QA-CHAT-GRAY-ONE-WALLPAPER',guideIds:['app-chat'],title:'聊天 · 灰度总开关与背景清晰度',status:'qa-pending',highlights:['个人功能灰度一个开关控制聊天内所有头像、照片、表情与预览。上传背景减少默认叠白，保留独立图片和已设参数。']},
    {date:'2026-12-25',taskId:'QA-NOVEL-ARCHIVE-PLAN',guideIds:['app-novel'],title:'小说工坊 · 作品设定、资料库与章节策划',status:'qa-pending',highlights:['点击作品标题进入原作品管理，编辑设定、人物、时间线、伏笔及本章策划。原数据保存结构不变，续写使用本书本章策划。']},
    {date:'2026-12-25',taskId:'QA-NOVEL-NO-MOCK',guideIds:['app-novel'],title:'小说工坊 · 清理旧样机资料',status:'qa-pending',highlights:['原书架、创作区、读者回音、作者档案界面保留，仅显示真实保存的作品与作者资料；未知统计保持空值。']},
    {date:'2026-12-25',taskId:'QA-API-RENAME-VIEWPORT',guideIds:['app-settings'],title:'API 预设 · 重命名浮层',status:'qa-pending',highlights:['键盘弹出时重命名浮层在可见区域保持居中，原背景和预设参数不变。']},
    {date:'2026-12-23',taskId:'QA-DESKTOP-RETURN-PAGE',guideIds:['desktop'],title:'桌面 · 返回原页面',status:'qa-pending',highlights:['打开应用后，应用返回桌面与浏览器后退恢复原桌面页码；当前标签页刷新保留，不同账号相互独立。页面被移除时回到最后可用页；人在桌面点击黑条仍返回第一页。']},
    {date:'2026-12-23',taskId:'QA-DESKTOP-ICON-SHAPES',guideIds:['desktop'],title:'桌面图标 · 原图轮廓与自定义形状',status:'qa-pending',highlights:['工作台 → 图标，在应用行点「REPLACE」并选择照片，再在原位打开的图标浮层选原图、方形、圆形或爱心，预览后保存。原图保留透明 PNG/WebP 的透明边缘，不替 JPG 抠图。已上传的图标可点该行「已自定义」调整，不必重传；批量上传则在预览内选「轮廓」再确认。轮廓随选中的图标收入作品和主题备份。']},
    {date:'2026-12-25',taskId:'QA-GROUP-VIDEO-RESUME',guideIds:['app-chat'],title:'群视频 · 继续同一通话',status:'qa-pending',highlights:['群聊中的4至7位参与者按人数满格布局，实时发言标识随角色发言改变。收起后通过聊天列表中的群通话提示恢复同一通话，不重复写回执。']},
    {date:'2026-12-25',taskId:'QA-AI-FORUM-SWITCH',guideIds:['app-forum'],title:'AI 论坛 · 切换浏览',status:'qa-pending',highlights:['讨论和发现切换减少重复读取，原有帖子、主题与个人头像保持一致。']},
    {date:'2026-12-25',taskId:'QA-MOBILE-SMALL-REPAIRS',guideIds:['app-worldbook','app-cafe','app-footprint'],title:'手机适配 · 世界书、咖啡馆、角色足迹',status:'qa-pending',highlights:['世界书导入后列表保持原白底；小店经营五个导航和角色足迹三个导航与底部返回热区分开。']},
    {date:'2026-12-25',taskId:'QA-WALLET-TOP-SPACE',guideIds:['app-wallet'],title:'手机适配 · 钱包顶部',status:'qa-pending',highlights:['钱包、交易账单、亲密付按系统安全区留白，原账本与操作不变。']},
    {date:'2026-12-23',taskId:'QA-ANDROID-MOTION-PHOTO',guideIds:['app-chat','forum-moments'],title:'安卓标准JPEG · 原始动态照片',status:'qa-pending',highlights:['LIVE PHOTO支持标准Motion Photo 1.0普通JPEG＋MP4两段原文件（仅支持零填充），保留两个原始媒体资源；不支持旧MicroVideo偏移、扩展XMP、HDR GainMap、HEIC/AVIF，手动配对仍可用；选择冲突时取消后重选，普通图片入口保持不变。苹果原生自动配对仍未确认。']},
    {date:'2026-12-23',taskId:'QA-MOMENTS-LIVE-PHOTO',guideIds:['forum-moments'],title:'朋友圈 · 动态照片',status:'qa-pending',highlights:['一张照片加对应0.5–6秒 MP4/MOV占九宫格一格；可与普通图混排，点LIVE查看、PLAY LIVE主动播放，关闭退后台释放。任何资源失败整帖不发，原图视频均随备份校验。']},
    {date:'2026-12-23',taskId:'QA-CHAT-LIVE-PHOTO',guideIds:['app-chat'],title:'聊天 · 动态照片',status:'qa-pending',highlights:['聊天＋更多功能 LIVE PHOTO 手动选择照片和0.5–6秒 MP4/MOV；保留原图与短视频，点LIVE主动播放，关闭立即释放。原生相册自动配对尚未验收。']},
    {date:'2026-12-23',taskId:'QA-MOMENTS-NINE',guideIds:['forum-moments'],title:'朋友圈 · 九宫格图片',status:'qa-pending',highlights:['朋友圈可一次多选最多9张图片，保留添加次序；点图查看，单张保持原纸框，九张呈3×3。失败不发半帖，保留草稿；离屏释放图片，原图随朋友圈备份校验。']},
    {date:'2026-12-23',taskId:'QA-LIVE-CORE',guideIds:['app-live'],title:'直播间 · 主播接话与背景',status:'qa-pending',highlights:['主动发送才触发角色回复；退后台停止未完成的接话，不自动重试；草稿与角色背景保留。媒体备份校验 GIF 和本账号归属。']},
    {date:'2026-12-23',taskId:'QA-COUPLE-AI',guideIds:['app-couple'],title:'情侣空间 · AI角色邀请',status:'qa-pending',highlights:['支持实发到选定角色会话，角色按人设决定是否接受；仅实际回复成功落库才建立关系。拒绝、过期、撤回、解除与独立照片均保留账号和角色隔离。']},
    {date:'2026-12-23',taskId:'QA-MEMORY-DAILY-NARRATIVE',guideIds:['app-memory'],title:'记忆空间 · 按日整理回忆与记忆管理',status:'qa-pending',highlights:['重要事件按真实日期合并成一段回忆，不复制闲聊记录；原聊天仍在 INDEX。记忆管理可确认、固定或取消固定、删除，删除记忆不删聊天。按日自动整理默认关闭，授权后只处理前台单聊，每次最多30条、每角色每天最多额外12次配置API调用；待确认记忆不会带入后续对话。']},
    {date:'2026-12-23',taskId:'QA-READING-SAFE-WINDOW',guideIds:['app-library'],title:'阅读保存、共读与长书定位',status:'qa-pending',highlights:['新旧本机书籍及段评安全读取，清空事务失败保留原资料；后台停止共读。分类备份保护今日已用额度，长书仅渲染当前窗口，保留完整内容与定位。']},
    {date:'2026-12-23',taskId:'QA-READER-PAPER-LOCAL-FONT',guideIds:['app-library'],title:'阅读 · 实体书与本机字体',status:'qa-pending',highlights:['桌面 → 阅读 → 设置 → 导入字体，选择 16 MB 以内的 TTF、OTF 或 WOFF2。打开书点正文 → 阅读设置 → 本机字体，选用后仅改变阅读正文，不改其他应用；选「衬线」可恢复原字体。不支持的文件不会覆盖旧字体。实体书默认关闭；开启后书名与章号在页脚，展开「纸页细调」可改字距、页边距、纸纹；引文标红可关闭或选颜色。在「纸面与颜色」可改正文、书名与章序颜色，导入纸面图并调透明度；「章节与页脚」有三种章标题样式和可选进度；「字体与标记」可为引文单独选字体、另给《书名号》选颜色。原文不变，也不覆盖普通阅读样式。']},
    {date:'2026-12-24',taskId:'QA-LOCAL-ROLE-VOICE',guideIds:['app-settings'],title:'免费内置声音',status:'qa-pending',highlights:['03语音合成中打开自定义声音，选择普通话免费内置2款女声、10款男声；日语、韩语、英语各5男5女，需在专门声线页底部确认外语模型许可，先点独立「下载语音包」，显示进度、可暂停并续下已验证分块；下载后在设备内AI合成；按角色绑定、输入自定义试听文字并试听，推荐预设一键选用；高级细调支持音高语速音量、句间停顿和声音明暗。系统声线作为备用，原MiniMax保留但绝不自动收费。其他语言及混合英文仍待接入，不支持真人录音复刻。']},
    {
      date: '2026-12-16',
      pr: 656,
      taskId: 'STAGE13-IME-01',
      guideIds: ['chat-history-recovery'],
      title: '输入法选词与发送',
      status: 'qa-pending',
      highlights: ['输入法选词时，回车确认候选词。确认内容后点 SEND 发送。']
    },
    {
      date: '2026-12-16',
      pr: 657,
      taskId: 'STAGE13-SETTINGS-09',
      guideIds: ['chat-settings'],
      title: '返回对话体验设置',
      status: 'qa-pending',
      highlights: ['从消息音效、震动反馈或长按气泡子页点 BACK 回到对话体验，再点 INDEX 回到设置目录。']
    },
    {
      date: '2026-12-13',
      pr: 651,
      taskId: 'MAO-INC16',
      guideIds: ['chat-history-recovery', 'worldbook-bindings', 'other-apps'],
      title: '聊天资料与应用返回',
      status: 'qa-pending',
      highlights: ['世界书读取失败时，检查当前角色或群聊的挂载后再重试。', '查手机从详情返回列表时保留原来的滚动位置。']
    },
    {
      date: '2026-12-12',
      pr: 646,
      taskId: 'V19-MOBILE-ACCEPTANCE-20261211',
      guideIds: ['chat-offline-scene'],
      title: '线下赴约与场景设置',
      status: 'qa-pending',
      highlights: ['补充开始赴约、关闭设置浮层和返回聊天的操作。']
    },
    {
      date: '2026-12-11',
      pr: 644,
      taskId: 'V19-FINAL',
      guideIds: ['chat-message-recall-delete'],
      title: '聊天消息撤回与删除',
      status: 'qa-pending',
      highlights: ['补充长按菜单中 RECALL 与「删除这条」的区别及刷新后的检查方法。']
    },
    {
      date: '2026-12-09',
      pr: 640,
      taskId: 'DELIVERY-037',
      guideIds: ['chat-list-actions', 'chat-settings', 'chat-style', 'chat-history-recovery'],
      title: 'Archive V19 聊天接管与旧主题退役',
      status: 'qa-pending',
      highlights: ['首页 SEARCH 原地浮现半透明档案搜索，保留独立聊天记录搜索；MENU 打开折叠设置，点击角色名切换相处方式，底部 [ + ] 打开 Action Matrix。旧主题仅留历史记录，不再激活。正式 QA 与真机验收尚待完成。']
    },
    {
      date: '2026-12-06',
      pr: 640,
      taskId: 'ARCH-004-PWA-STAMP',
      guideIds: ['chat-list-actions', 'chat-history-recovery'],
      title: 'PWA 缓存一致性与 V11 首帧样式',
      status: 'qa-pending',
      highlights: ['Service Worker JS/CSS fetch handler 改为版本化缓存（mao_rev 一致才写缓存）；chat.html 与 chat-detail.html 的 V11 R91 CSS 从 body 底部移到 head 同步加载，消除首帧裸露与 bfcache 返回重排；chat-beauty 与 r91-chat-ui 动态加载链显式继承父脚本 mao_rev，APP_SHELL 条目由构建时 stamp-pwa-release.mjs 统一追加。']
    },
    {
      date: '2026-12-06',
      pr: 635,
      taskId: 'R91-V11-DELIVERY-037',
      guideIds: ['chat-list-actions', 'chat-settings'],
      title: '手机返回聊天与钱包权限显示修复',
      status: 'qa-pending',
      highlights: ['返回聊天首页时保持 V11 排版，左滑操作一次只展开一行；云端消息与钱包读取权限沿用现有头部和开关样式，授权仍可随时撤销。']
    },
    {
      date: '2026-12-06',
      pr: 638,
      taskId: 'R91-V11-TRAE-035',
      guideIds: ['chat-history-recovery', 'chat-list-actions'],
      title: '聊天图片刷新后恢复',
      status: 'qa-pending',
      highlights: ['聊天图片在刷新、整页重渲染或从设置页返回后会从本机媒体库重新恢复；发送失败时不会留下无引用的图片资源。']
    },
    {
      date: '2026-12-06',
      pr: 637,
      taskId: 'R91-V11-TRAE-035',
      guideIds: ['chat-settings', 'chat-list-actions'],
      title: '视频通话初始标题修正',
      status: 'qa-pending',
      highlights: ['从加号菜单进入视频通话时，打开即显示“视频通话”和“切换语音”，不再在连接前短暂误显语音模式；语音与群通话标题保持正确。']
    },
    {
      date: '2026-12-05',
      pr: 635,
      taskId: 'R91-V11-FINAL',
      guideIds: ['chat-list-actions', 'reply-bubbles'],
      title: 'V11 聊天与加号菜单',
      status: 'qa-pending',
      highlights: ['加号面板保留相片、群组工具与视频通话。聊天顶部区分线上聊天模式和正在输入。']
    },
    {
      date: '2026-12-04',
      pr: 625,
      taskId: 'CORE-JOINT-007',
      guideIds: ['account-qa', 'fanwai-story-qa'],
      title: 'R90+R91+CORE-INTEGRATION-002 联合整合',
      status: 'qa-pending',
      highlights: ['三 PR 联合整合，账号通信、真人社交与白灰聊天视觉统一交付；待手机与真人环境正式验收。']
    },
    {
      date: '2026-12-04',
      pr: 621,
      taskId: 'R91-CHAT-UI-01',
      guideIds: ['chat-list-actions', 'image-vision', 'home-photo-widgets'],
      title: '聊天列表左滑操作与灰色背景上传',
      status: 'qa-pending',
      highlights: ['聊天列表支持左滑置顶、标未读、免打扰和安全移出；空封面点击可上传清晰背景。视频通话与照片选择功能保留，只替换图标。']
    },
    {
      date: '2026-12-04',
      pr: 620,
      taskId: 'R90-R87-R88-DELIVERY',
      guideIds: ['chat-settings', 'desktop'],
      title: '手机界面与桌面图标联合交付',
      status: 'qa-pending',
      highlights: ['沿用聊天加号菜单、手机界面修复及 Mao. Soft 桌面图标的既有教程；联合交付待正式手机 QA。']
    },
    {
      date: '2026-12-03',
      pr: 619,
      taskId: 'R88-MAO-SOFT-DESKTOP',
      guideIds: ['desktop'],
      title: 'Mao. Soft 桌面图标',
      status: 'qa-pending',
      highlights: ['桌面默认图标换成 Mao. Soft 灰白图案。按原位置点击图标进入应用，也可在设置里继续使用自定义图标。']
    },
    {
      date: '2026-12-04',
      pr: 618,
      taskId: 'R87-MOBILE-QA',
      guideIds: ['chat-settings'],
      title: '手机界面与聊天加号菜单',
      status: 'qa-pending',
      highlights: ['点输入栏左侧「＋」打开纵向功能列表。点「更多」展开其他工具，点列表外侧收起。']
    },
    {
      date: '2026-12-04',
      pr: 614,
      taskId: 'CHAT-CORE-INTEGRATION-R74',
      guideIds: ['reply-bubbles', 'backup-integrity'],
      title: '聊天、角色档案与备份整合',
      status: 'qa-pending',
      highlights: [
        '可在角色档案展开「06 相遇经历」，查看该角色已有的真实记录。',
        '可在对话设置切换回复气泡模式，在备份入口核对导出完整性。'
      ]
    },
    {
      date: '2026-12-02',
      pr: 608,
      taskId: 'B04-05-06',
      guideIds: ['backup-integrity'],
      title: '备份完整性清单与可回滚恢复',
      status: 'qa-pending',
      highlights: [
        '导出时会写入完整性清单，记录数据键、数据库版本、记录数和账号归属；缺项会明确标记为不完整。',
        '导入前先校验全部数据；损坏的图片、音频、字体或重复主键会被拒绝，目标数据不会被清空。',
        '恢复前会为 localStorage 和将被覆盖的 IndexedDB 建立本机恢复点，失败时自动回滚。'
      ]
    },
    {
      date: '2026-11-28',
      pr: 566,
      taskId: 'CHAT-REPLY-UX-001',
      guideIds: ['reply-bubbles'],
      title: '单聊短句回复与输入状态',
      status: 'qa-pending',
      highlights: [
        '线上单聊通常自然拆分为 2–3 条短气泡，最多 5 条；简单回答可以只发一条。',
        '回复期间顶部显示「正在输入…」，空闲时显示绿色小圆点。',
        '点击星星继续按钮后显示忙碌状态，完成后恢复。'
      ]
    },
    {
      date: '2026-11-29',
      pr: 417,
      taskId: 'ECO-LINK-005-STYLE-001',
      guideIds: ['other-apps'],
      title: '角色档案编号统一与线下页面精简',
      status: 'qa-pending',
      highlights: [
        '「相遇经历」排在 05 之后并显示为 06，沿用同一白底编号列表，不再显示独立箭头。',
        '线下对话底部的「剧情摘要」面板与对应设置入口已移除；聊天历史和角色级记录保持不变。'
      ]
    },
    {
      date: '2026-12-02',
      pr: 606,
      taskId: 'B03-03-WORLDBOOK-SYNC-001',
      guideIds: ['worldbook-bindings'],
      title: '世界书挂载在角色档案与对话设置之间双向同步',
      status: 'qa-pending',
      highlights: [
        '同一账号同时打开角色档案和对话设置时，任一侧保存世界书挂载，另一侧的已打开页面会自动更新勾选。',
        '本地有未保存的世界书勾选时不会被另一页面的修改静默覆盖，会保留当前选择并提示冲突。',
        '不同账号各自保存自己的挂载，即使角色编号相同也不会互相读取或覆盖；唯一创作者账号继续使用原有数据。',
        '账号数据隔离未就绪或世界书读取失败时会明确拒绝读写，不会退回未隔离的本地数据。'
      ]
    }
  ];
  var GUIDES = [
    {
      "id": "fanwai-story-qa",
      "category": "聊天",
      "title": "番外剧场与隐藏故事设置",
      "summary": "角色线上单聊中的独立番外；先选择预设主题或自定义故事，设置默认折叠，不干扰主线聊天或长期记忆。",
      "location": "桌面 → 聊天 → 打开一位角色的单聊 → 输入栏「＋」→「番外」→ 故事页面「···」。",
      "steps": [
        "进入一对一角色聊天，点底部「＋」，选择「番外」；群聊与未登录的错误账号环境不应显示该入口。",
        "选择番外主题并预览，或者填写自定义故事；点故事页的「···」展开隐藏的「故事设置」。",
        "在「记忆方式」中选「不带记忆」或「参考角色记忆」，并可将「对话篇幅」设为短篇 40 条、中篇 80 条、长篇 100 条。",
        "角色人设始终保留；可选记忆只用于这篇番外，不允许写入原聊天、长期记忆或钱包。保存失败或设置未安全读取时，应阻止按错误偏好开始生成。",
        "中途离开后可从目录重新打开故事，先核对已保存的内容再继续。删除前看清故事名；页面提示保存失败时不能当作成功，请先保留原文。"
      ],
      "test": "创建短篇后关闭再打开，检查能否继续阅读；切换记忆方式不应改变原有聊天。",
      "href": "../chat/chat/chat.html",
      "action": "打开聊天",
      "issue": true,
      "defaultNote": "发现保存失败、账号不对或主线记录变化时，先停止操作，保留原来的资料。"
    },
    {
      "id": "account-qa",
      "category": "设置",
      "title": "账号与管理员中心",
      "summary": "用已有账号登录，可以查看账号 ID、登录设备和会话。只有管理员才能进入管理中心。",
      "location": "账号入口 → 已有账号 · 登录；登录后桌面 → 设置 → 顶部账号 → 账号管理。",
      "steps": [
        "有账号就选「已有账号 · 登录」，不必重新注册。不要覆盖原有管理员资料。",
        "登录后打开「设置」，点击顶部账号信息进入「账号管理」，检查永久 ID、登录设备、登录会话及退出入口。",
        "修改密码时输入当前密码，新密码需要 10–128 位，两次输入必须一致。",
        "管理员中心只有受服务器授权的管理员会话能访问；不能仅根据页面是否显示按钮判断权限安全。",
        "本机备份不等于云端账号的可恢复备份。切换设备或账号前，请先确认正确的登录信息。",
        "出现连接暂时中断时，在线前台会自动重试确认登录；仍未恢复可以点击「重新连接」。停用账号不会因为重试恢复权限。"
      ],
      "test": "先确认登录的是自己的账号，再查看资料或退出；不要为了试用而停用、重置或清空账号。",
      "href": "../account/index.html",
      "action": "打开账号入口",
      "issue": true,
      "defaultNote": "如果资料不是自己的，请立即停止操作并退出，不要清空数据或重新创建管理员。"
    },
    {
      id: 'desktop', category: '入门', title: '桌面、翻页与应用入口',
      summary: '先认识桌面图标、页面翻页和编辑模式。新应用会自动出现在桌面，不需要重新摆放旧图标。',
      location: '小手机首页桌面。每个图标都可以点击进入对应应用。',
      steps: [
        '点击桌面图标打开应用；左右滑动桌面可切换页面。',
        '长按桌面空白处或图标进入编辑状态，可以拖动应用、调整位置。',
        '长按桌面空白处，在菜单点「摆放方式」可切换自动补位或自由摆放；自由摆放时图标可放在任意空位，中间可以留空。',
        '完成后点击顶部「完成」退出编辑状态。不要误点图标上的移除标记。',
        '「教程」图标会固定加入桌面；旧的桌面排列会保留，新图标放到「设置」附近。'
      ],
      test: '打开两个不同桌面页面，再点开「教程」并返回桌面，确认原有图标和挂件位置没有被重置。',
      href: '../index.html', action: '返回桌面'
    },
    {
      id: 'chat-settings', category: '聊天', title: '打开单个角色的对话设置',
      summary: '聊天设置是按当前角色分别保存的，不是全局设置。右上角 [ MENU ] 进入当前会话的设置页。',
      location: '桌面 → 聊天 → 点开一个角色 → 聊天右上角「⋯」。',
      steps: [
        '先从桌面打开「聊天」，再点开一位角色的聊天详情。',
        '点聊天顶部右侧 [ MENU ]，页面应跳转到「对话设置」。',
        '展开对应的折叠目录，即可找到回复气泡模式、主动联系、自然追问、记忆条数、消息音效、表情包挂载等项目。',
        '调整全局偏好时，从桌面打开「设置」里的「09 对话体验」。在消息音效、震动反馈或长按气泡子页点 BACK 返回，再点 INDEX 回到设置目录。',
        '如果手机点不开对话设置，请保留当前数据，并记下是从浏览器还是桌面图标进入的。'
      ],
      test: '连续打开两个不同角色的对话设置，确认页面能进入，且各角色设置不会串到另一个角色。',
      href: '../chat/chat/chat.html', action: '打开聊天', issue: true,
      defaultNote: '如果仍然点不开，请说明使用的浏览器、是否从桌面打开，以及点了哪一步。'
    },
    {
      id: 'home-photo-widgets', category: '桌面', title: '桌面照片组件：明信片与拍立得',
      summary: '桌面明信片背景和拍立得照片默认显示浅灰占位。点击图片区域即可选择自己的照片，空白状态不会放入生成的示例图片。',
      location: '桌面首页 → 明信片卡片上半部 / 拍立得照片区域。',
      steps: [
        '桌面明信片的上半部为空时显示浅灰占位，点击背景空白区域即可选择自己的背景图片。',
        '明信片头像、名称和签名仍可分别编辑；点击这些内容不会误打开背景图片选择器。',
        '拍立得照片区域为空时显示浅灰占位，点击照片区域选择自己的照片。',
        '上传后图片按清晰原图显示，不添加模糊或白雾遮罩；再次点击对应图片可以更换。',
        '首次打开只恢复这两个组件的预览图片，不清除明信片头像、名称、签名或其他桌面数据。'
      ],
      test: '分别点击明信片背景和拍立得照片区域，选择两张测试图片；刷新桌面确认两张图片都保留且清晰。检查头像、名称、签名和其他桌面组件没有被重置。',
      href: '../index.html', action: '返回桌面', issue: true,
      defaultNote: '可以先用一张不重要的图片试换，满意后再选正式使用的图片。'
    },
    {
      id: 'chat-list-actions', category: '聊天', title: '聊天列表左滑与灰色背景上传',
      summary: '在聊天列表向左滑动可以使用置顶、未读、免打扰和移出列表；没有背景图片时，点击浅灰占位区选择自己的图片。',
      location: '桌面 → 聊天列表；聊天列表顶部浅灰封面区域。',
      steps: [
        '在聊天列表中找到需要操作的角色或群聊，从卡片上向左滑动，显示操作区。',
        '点「置顶」可把会话放到原有置顶分区；点「未读」会标记未读，重新进入该会话后按现有阅读规则清除。',
        '点「免打扰」会停止该会话的顶部弹窗提醒，但未读计数仍会保留；再次点可关闭免打扰。',
        '点淡红色「删除」后先确认。该操作只把会话从当前列表移出，不会清除聊天历史或群资料。',
        '聊天列表顶部浅灰封面区域可直接打开本机图片选择器。已选过图片也可以再次点击换图，取消选择保留原图。上传后按原图显示，不会加模糊或白雾。',
        '首页 [ SEARCH ] 原地打开半透明搜索层，点击 [ CLOSE ] 返回列表；对话记录搜索仍可独立打开。进入聊天详情，点 [ + ] 打开 Action Matrix，PHOTO 为相册、VIDEO 为视频，点 [ TRANSLATE ] 切换中文，更多功能折叠在 MORE 内；群聊专属功能只在群聊显示。'
      ],
      test: '用测试角色依次验证置顶、未读、免打扰和删除确认；删除后检查聊天历史仍存在。再上传一张测试背景，确认清晰显示且返回后仍可使用。',
      href: '../chat/chat/chat.html', action: '打开聊天', issue: true,
      defaultNote: '先用不重要的对话熟悉操作，不要用唯一保留的聊天尝试删除。'
    },
    {
      id: 'group-album-1229', category: '聊天', title: '群相册 · 查看群聊图片与文件',
      summary: '查找当前群聊中可见的图片和文件。',
      location: '群聊 → 对话设置 → 归档 → 群相册。',
      steps: ['进入群相册，点图片查看原图，点文件查看详情。','点添加图片并确认后，图片会发送到当前群聊。'],
      test: '打开另一个群聊，确认只显示该群可以查看的图片和文件。',
      href: '../chat/chat/chat.html', action: '打开聊天'
    },
    {
      id: 'chat-offline-scene', category: '聊天', title: '赴约和线下场景设置',
      summary: '短线下会先显示赴约路线，长线下直接进入剧情。',
      location: '单人聊天 → 聊天模式。',
      steps: [
        '选择「短线下 · 赴约」，选好目的地后点 BEGIN。抵达后会自动进入剧情。',
        '想直接进入剧情时，选择「长线下 · 小说」。',
        '在剧情页点 [ MENU ] 打开设置。按 Esc 或浏览器返回键可关闭最上层浮层，继续阅读。'
      ],
      test: '关闭设置后确认仍在原场景，焦点已回到 [ MENU ]。',
      href: '../chat/chat/chat.html', action: '打开聊天'
    },
    {
      id: 'chat-message-recall-delete', category: '聊天', title: '撤回和删除单条消息',
      summary: '在单聊或群聊内长按消息，可撤回支持撤回的消息，或从对话中删除该条消息。',
      location: '聊天列表 → 进入单聊或群聊 → 长按消息气泡。',
      steps: [
        '长按目标消息。菜单出现 RECALL 时，点击它可撤回消息。原位置会显示「你撤回了一条消息」或带角色名称的撤回提示。',
        '点「删除这条」会直接移除这条消息。聊天列表左滑的「删除」是另一项操作，用于移出会话。'
      ],
      test: '用两条测试消息分别验证撤回和删除。重新进入会话后，确认撤回提示仍在，已删除消息仍不显示。',
      href: '../chat/chat/chat.html', action: '打开聊天'
    },
    {
      id: 'reply-bubbles', category: '聊天', title: '多气泡回复：单条 / 自动 / 连续多条',
      summary: '每个角色可以单独选择回复形式；线上单聊的自动回复通常自然拆成 2–3 条短气泡，最多 5 条，简单回答可以只发一条。',
      location: '聊天 → 角色聊天详情 → 右上角「⋯」→ 对话设置 →「回复气泡模式」。',
      steps: [
        '「单条」：每轮回复合并为一条完整气泡。',
        '「自动」：线上单聊通常按语义分成 2–3 条独立短气泡，最多 5 条；简单回答不机械凑数。',
        '「连续多条」：按句意分开发送，最多 5 条；「单条」设置仍然保持一条完整消息。',
        '逐条显示之间会有约 2–3 秒停顿。回复进行中，聊天顶部显示「正在输入」和角色名称；空闲时显示当前聊天模式。',
        '底部星星继续按钮发起继续回复后会暂时进入忙碌状态，完成后恢复；不要连续重复点击。'
      ],
      test: '用测试角色发送包含多个自然信息点的消息，观察自动模式是否通常分成 2–3 条、每条间隔约 2–3 秒；再测试简单回答允许只发一条，并观察顶部输入状态与星星按钮恢复。',
      href: '../chat/chat/chat.html', action: '打开聊天'
    },
    {
      id: 'role-contact', category: '聊天', title: '角色主动联系与自然追问',
      summary: '两个开关用途不同：主动联系是角色在合适时机主动发消息；自然追问是在你暂未回复时续接话题。',
      location: '聊天 → 角色详情 →「⋯」→ 对话设置 → SOCIAL 区域。',
      steps: [
        '设置云端作息时，切换角色后请等读取完成。设备配对时请完整复制配对码，不要分享给他人。',
        '打开「主动联系」，可选最短联系间隔：24 / 48 / 72 小时。',
        '页面说明：主动联系只在 MAOMAO 前台打开时检查，需要 API；至少安静 8 小时，每天全局最多一次判断。',
        '「自然追问」是另一个独立开关，最多三次；你一回复就终止，默认关闭。',
        '这两个功能不同于后台 Web Push。设置 → 云端服务 → 云端推送可单独授权角色简介与每日问候；独立云端模型未配置时只能使用免费测试，锁屏能否收到，请以自己手机上的实际通知为准。'
      ],
      test: '先确认开关和间隔能保存；不要只凭页面显示「已开启」就认定后台主动消息或系统通知已通过。',
      href: '../chat/chat/chat.html', action: '打开聊天', issue: true
    },
    {
      id: 'chat-history-recovery', category: '聊天', title: '聊天中断和保存失败时怎么处理',
      summary: '单聊回复中途离开页面后，重新打开原会话可恢复已记录的可见片段。恢复不会再次发起模型请求。',
      location: '桌面 → 聊天 → 打开原会话。',
      steps: [
        '单聊和群聊中，用输入法回车选词后，点 SEND 发送文字。GEN 只生成回复，会保留尚未发送的草稿。',
        '生成回复时，看到 STOP 就可以点它停止当前会话的回复。输入框为空也能停止。若正在排队发送文字，按钮仍显示 SEND，点它会发送草稿。',
        '如果看到「保存状态无法确认」，先刷新并检查最后一条记录。确认记录不存在后再重试，避免重复发图或发消息。',
        '如果切换页面时单聊回复尚未结束，返回原会话查看已经恢复的文字。再次刷新时同一片段只会保留一次。',
        '从「＋」打开「语音」，选择时长并输入文字。点击发送后等待消息保存；如果提示保存失败，输入和时长会保留，可再次点击发送。',
        '其他窗口修改记录时，旧窗口的编辑可能会被取消。刷新后找到原消息再编辑。'
      ],
      test: '用测试角色检查中断后返回原会话的恢复行为，并在第二个标签页确认之前的消息仍然存在。',
      href: '../chat/chat/chat.html', action: '打开聊天'
    },
    {
      id: 'stickers', category: '角色', title: '角色专属表情收藏与自动发送',
      summary: '表情先进入全局表情包库，再收藏给某个角色。每个角色只会使用自己的收藏。',
      location: '角色聊天详情 → 输入栏「＋」→「表情包」→「全部表情」→「收藏给 TA」。',
      steps: [
        '在聊天详情点输入栏旁边的「＋」，再选「表情包」。',
        '切换到「全部表情」，找到一张想让这个角色使用的表情。',
        '点图片下方「收藏给 TA」。收藏成功后按钮显示「已收藏」。',
        '切换上方的「角色表情」标签，可以查看该角色专属收藏；「全部表情」只用于浏览全部可用表情。',
        'AI 自主发送仅针对线上一对一的正常可见回复；每轮最多一张，也可能判断这轮不需要表情。',
        '需要添加新表情时，点面板底部「管理 / 添加表情包」，进入表情包管理页。'
      ],
      test: '给角色 A 收藏一张表情，再打开角色 B 的聊天，确认 B 的「角色表情」里不会出现 A 的收藏。注意点「收藏给TA」，不要点表情图片本身；点图片会直接把表情发送到聊天。',
      href: '../chat/chat/chat.html', action: '打开聊天'
    },
    {
      id: 'avatars', category: '角色', title: '角色头像收藏与配对头像',
      summary: '头像收藏和聊天设置是两个独立入口；每个主角色的头像收藏分开保存。',
      location: '桌面 →「角色库」→ 点开一个角色 → 角色档案中的「头像收藏」和「配对头像」。',
      steps: [
        '从桌面打开单独的「角色库」应用，不是「世界书」。',
        '点进某个角色，进入这个角色自己的档案页。',
        '在「头像收藏」区域点「添加头像」，可以把图片加入该角色图库。',
        '在「配对头像」区域，点头像卡片上的「选择配对」，选满两张后点「建立配对」。已配对的卡片还可「保存名称」「交换 A/B」或「解除配对」。',
        '头像切换和配对只作用于当前角色，不会把别的角色的图库合并进来。'
      ],
      test: '给两个角色分别添加头像，再检查两边的头像收藏；尝试建立一组配对，确认原图仍各自保留。',
      href: '../worldbook/characters/characters.html', action: '打开角色库'
    },
    {
      id: 'image-gallery', category: '图片', title: '角色生图与角色图片图库',
      summary: '这是角色的场景图片库，不是头像收藏。AI 自主挑图发送使用的是这里生成并保存的图片。',
      location: '桌面 →「设置」→「角色生图与图库」。',
      steps: [
        '打开「角色生图与图库」，先在「选择角色」里选中要编辑的角色。',
        '填写「固定外貌描述」和「画风关键词」，然后点「保存角色设定」。固定外貌只写稳定特征。',
        '在「生成一张图片」里填写场景补充，点「生成图片」。',
        '生成后到下方「角色图库」查看图片；可按「全部 / 私密 / 公开」筛选。每张图片还可设为私密或公开，也可删除；默认是私密图片。',
        '图片生成需要在「设置 → API 设置」配置可用的图片模型；图片模型与聊天模型分别配置，共用当前 API Key。'
      ],
      test: '选定一个角色生成一张图片，确认图库显示在该角色名下；切换到另一个角色，确认图库内容没有混在一起。',
      href: '../settings/settings.html?page=02&sub=role-images', action: '打开角色生图'
    },
    {
      id: 'gallery-autosend', category: '图片', title: '角色从自己的图库自主挑图发送',
      summary: '有图库后，AI 可以在合适的聊天语境中挑选图片主动发送；不是每一轮都必须发图。',
      location: '先在「设置 → 角色生图与图库」生成图片，再回到该角色的线上单聊。',
      steps: [
        '先确认当前角色的「角色图库」里至少有一张已保存图片。',
        '打开这个角色的一对一线上聊天，正常聊与图片场景相关的话题。',
        '当语境适合时，角色可以从自己的图库中选择图片发送；最多两张。',
        '这是自主选择行为，不保证每一轮触发；群聊、旁白、静默回合和重生成不走这条自动发图路径。',
        '自主挑图只使用标记为「公开」的图片。新图默认私密。发图前会再次检查这张图的状态。',
      ],
      test: '先只放入可公开分享的测试图片，再用自然聊天语境检查是否能选对；不要把私人照片用于自动发图测试。',
      href: '../chat/chat/chat.html', action: '打开聊天'
    },
    {
      id: 'image-vision', category: '图片', title: '聊天图片识别',
      summary: '把图片作为聊天附件发送，并在同一条消息里说清楚希望角色看什么、回答什么。',
      location: '角色聊天详情 → 输入栏「＋」→「图片」，选择图片后发送。',
      steps: [
        '进入一对一角色聊天，点输入栏旁边的「＋」。',
        '选择「图片」，从相册选一张图片。',
        '在消息中补充清楚的问题，例如「帮我看看这张图里有什么」，再发送。',
        '能否识别取决于当前聊天 API / 模型是否支持图片输入；如果服务商不支持视觉输入，文字聊天仍可用，但识图不能算通过。'
      ],
      test: '发送一张内容明确的图片并提问，检查角色回答是否对应图片本身，而不是凭空猜测。',
      href: '../chat/chat/chat.html', action: '打开聊天'
    },
    {
      id: 'memory', category: '角色', title: '记忆与世界书',
      summary: '记忆用于保存角色关系和长期信息；世界书用于补充世界设定、背景资料和关键词条目。',
      location: '桌面 →「记忆」或「世界书」。',
      steps: [
        '点桌面「记忆」进入角色记忆页面，先确认当前选中的角色。',
        '打开「记忆管理」可逐条修改同日回忆。删除卡片会删除其中列出的全部记忆，原聊天仍会保留。',
        '点桌面「世界书」管理世界设定条目；按条目内容和触发词组织资料。',
        '聊天中的记忆条数另有角色级设置：聊天 →「⋯」→ 对话设置 → 记忆条数。',
        '不要把世界书条目、角色人设和聊天记录当成同一种数据；它们承担不同作用。'
      ],
      test: '分别打开记忆和世界书页面，确认可以看到角色对应的数据；换角色后确认内容隔离。',
      href: '../worldbook/worldbook/worldbook.html', action: '打开世界书'
    },
    {
      id: 'api-settings', category: '设置', title: 'API 设置与图片模型',
      summary: '聊天模型和图片模型需要分别配置。没有可用 API 配置时，相关 AI 功能不会正常执行。',
      location: '桌面 →「设置」→「API 设置」；图片生成入口在同页的「角色生图与图库」。',
      steps: [
        '打开桌面「设置」，进入「API 设置」。',
        '配置服务商、API Key 和聊天模型，并按页面提示测试连接。',
        '若要生成图片，还要配置图片模型名称；聊天模型与图片模型是两项配置。',
        'API Key 只保存在当前浏览器的本地配置中；不要把密钥写进测试备注或导出的反馈文件。'
      ],
      test: '确认聊天 API 测试连接结果；若没有配置图片模型，不要把图片生成失败误判为图库代码故障。',
      href: '../settings/settings.html', action: '打开设置'
    },
    {
      id: 'backup-integrity', category: '设置', title: '数据备份与恢复',
      summary: '整机备份会带上图片、音频和字体的原始字节与引用，并在导出时生成完整性清单；导入前先校验，失败不会清空现有数据。',
      location: '桌面 →「设置」→「数据备份与恢复」→ 导出全量备份 / 恢复数据。',
      steps: [
        '恢复时请暂停其他页面的编辑。若提示备份会让旧聊天或旧记忆重新出现，请保留本机记录并核对备份。',
        '在备份中心查看只读存储诊断。如果提示有未覆盖的数据，请保留原设备上的记录。新备份如提示校验和不匹配，请使用未改动的原文件。',
        '导出时等待完成提示。若提示“部分备份（不完整）”或列出缺少的音频、图片、字体，不要把这个文件当作可靠备份。',
        '完整的备份在文件内应有 __backup.complete 为 true 和 manifest 清单；清单记录 localStorage 键、各数据库版本、记录数与账号归属。',
        '恢复前会先校验整个文件。损坏的 base64、重复主键、缺少二进制、数量不符或来自更新版本的数据库会被拒绝，现有数据不会被清空。',
        '校验通过后会为 localStorage 和将被覆盖的 IndexedDB 建立本机恢复点；恢复失败会自动回滚。',
        '备份属于另一个账号时会要求再次确认；不确定时取消，避免把别人的数据恢复到当前账号。',
        '先保留原备份，尽量用不重要的资料熟悉恢复步骤，不要覆盖唯一一份聊天或角色资料。'
      ],
      test: '导出后确认备份文件已保存。恢复时先看清预览和提示；文件不完整就停止，保留现有聊天和图片。',
      href: '../settings/settings.html', action: '打开设置', issue: true,
      defaultNote: '不要用唯一一份资料练习恢复，别删除用来恢复的原文件。'
    },
    {
      id: 'chat-style', category: '外观', title: '聊天美化与主题商城',
      summary: 'Archive V19 是聊天唯一启用的界面；旧主题选择仅作历史保留，不会恢复旧布局。',
      location: '桌面 →「美化工作台」或「主题商城」。',
      steps: [
        '打开聊天，确认首页、对话及其他聊天页面都采用 V19。',
        '旧版美化设置和角色资料仍保留，不同角色的聊天数据不得因界面更新而互相覆盖。',
        '旧微信、iMessage、QQ 等聊天主题已经退役，不再切换为旧界面。',
        '聊天页面显示异常时，先记录具体页面、主题名称和操作步骤，再反馈问题。'
      ],
      test: '使用已有旧主题记录的测试账号，刷新聊天列表与详情，确认仍显示 V19，原有角色资料与历史聊天不丢失。',
      href: '../theme-studio/workbench.html', action: '打开美化工作台'
    },
    {
      id: 'forum-moments', category: '社交', title: '论坛与聊天时刻',
      summary: '论坛是独立社区应用；聊天相关动态和时刻从聊天设置中的工具入口进入。',
      location: '桌面 →「论坛」；聊天相关时刻可从聊天 →「⋯」→ 对话设置 → CHAT TOOLS 进入。',
      steps: [
        '点桌面「论坛」查看帖子、内容详情和个人相关页面。',
        '聊天底部可切换通讯录、朋友圈和我的；朋友圈切换后仍可继续查看原动态或编辑未发送的评论。',
        '进入角色聊天的对话设置后，找到「时刻」等聊天工具入口。',
        '角色自动评论、自动互动等开关属于社交自动化，不等于角色在聊天窗口主动发消息。',
        '出现空白详情或内容不显示时，先记录帖子标题和页面入口。'
      ],
      test: '分别打开论坛列表和一条帖子详情，再从对话设置打开时刻工具，记录每个页面能否正常加载。',
      href: '../forum/forum.html', action: '打开论坛'
    },
    {
      id: 'other-apps', category: '应用', title: '其他桌面应用在哪里',
      summary: '生活、创作和工具类入口都在桌面应用图标中；角色库也有独立入口，角色档案不在对话设置里。',
      location: '回到桌面，按应用名称打开：角色库、钱包、记账、外卖、情侣空间、共同成长、陪伴日历、游戏大厅、咖啡馆、直播间、视觉档案、阅读、信封、日记、小说工坊、触梦旅行、线下模式和店铺。',
      steps: [
        '返回桌面，左右滑动切换页面。',
        '找到「角色库」并点击打开；点某个角色卡片进入独立档案，可查看基本资料、人物关系和相遇经历。',
        '正式通过邂逅加入角色库的角色，会在档案中显示「06 相遇经历」；点击进入独立详情查看该角色真实记录。',
        '如果桌面图标曾被手动移除，可进入桌面编辑模式检查应用仓库；不要为了找入口重置整个桌面布局。',
        '日记首页按设备当天日期显示；历史日记仍按原日期保存和查看。',
        '信封：点信封展开信纸，长信轻触纸面两侧或左右滑动阅读。角色足迹：点时间线记录看详情，点顶部图片选择本机照片，保存失败保留原图。',
        '游戏大厅：侦探社可恢复当前账号角色的案件调查文字；完成游戏后点「跟TA聊聊」，确认带入输入框的话题再发送。',
        '破解密码时选择3、4、5位难度；自制剧本新增场景后可选择跳转目标，删除目标场景后重新选定再保存。',
        '应用内如果有自己的返回按钮，优先用页面内返回，避免直接关闭整个小手机。'
      ],
      test: '打开「角色库」并进入一位角色档案；确认档案对应当前角色，其他两个桌面应用也能正常打开并返回桌面。',
      href: '../index.html', action: '返回桌面'
    },
    {
      id: 'worldbook-bindings', category: '聊天', title: '世界书挂载：角色档案与对话设置双向同步',
      summary: '世界书按角色单独挂载，默认不挂载任何书（包括标记为全局的书）；在角色档案或对话设置任一页保存，另一页会自动跟随更新。',
      location: '桌面 →「角色库」→ 点一位角色 →「基本资料与人设」→ 世界书列表；或 桌面 → 聊天 → 点该角色 → 右上「⋯」→「挂载世界书」。',
      steps: [
        '进入角色档案的「基本资料与人设」，找到世界书列表。没有勾选就代表这个角色没有挂载任何世界书，标成全局的书也不会自动生效。',
        '勾选需要的书后保存。保存成功时，同一账号下另一个已经打开的对话设置页会同步显示相同勾选；从对话设置修改后，角色档案也会同样跟随。',
        '如果另一页正在改世界书且还没有保存，页面会提示「世界书已在其他页面修改」并保留你当前的勾选，不会静默覆盖你的选择。',
        '不同账号各自保存自己的挂载：即使两个账号用了相同的角色编号，也不会互相读取或覆盖；唯一的创作者账号继续使用原有数据，不受影响。',
        '页面提示账号数据隔离不可用或世界书读取失败时，先停止保存并重新进入。此时系统会明确拒绝读写，不会退回未隔离的本地数据，也不会把失败显示成已保存。'
      ],
      test: '用同一账号同时打开角色档案和对话设置两个标签页：在一侧保存挂载，确认另一侧自动更新；再换另一个账号打开同一角色，确认看不到上一个账号的挂载。',
      href: '../worldbook/characters/characters.html', action: '打开角色库',
      issue: true,
      defaultNote: '切换账号、浏览器标签或离线使用后，再确认一次当前账号和实际保存的内容。'
    },
    {
      id: 'font-library-1229', category: '设置', title: '字体管理 · 切换字体与调整字号',
      summary: '保存多个字体，切换或恢复初始字体，调整全局字号。',
      location: '桌面 → 设置 → 外观 → 字体管理。',
      steps: [
        '设置 → 外观 → 字体管理，点「UPLOAD FONT」选择一个字体文件。重复上传，就能把多个字体存进字体库。',
        '点字体名字切换。点名字旁的「×」只删除该字体。点「恢复初始字体」可用回原字体，字体库仍会保留。',
        '拖动字号滑块查看预览，点「SAVE」后全局字号生效。阅读页单独设置的字号不变。'
      ],
      test: '切换两个字体后恢复初始字体，确认列表仍保留两个文件。保存字号后检查阅读页的独立字号。',
      href: '../settings/settings.html?page=05&sub=font-manager', action: '打开字体管理'
    },
    {
      id: 'personal-mask-0101', category:'聊天', title:'个人资料与面具切换',
      summary:'面具类似切换身份。同一登录账号下，每个面具独立保留自己的角色、聊天、记忆、图片与个性资料。',
      location:'聊天 → 我的 → 右上角「个人资料」。',
      steps:[
        '在个人资料编辑头像、昵称、签名、性别、生日、地区、展示账号和本人设定；顶部封面可更换，保存后生效。',
        '点击 SWITCH MASK（切换面具）。新增面具时填写身份资料，新面具不会自动复制其他面具的联系人和聊天。',
        '首次切换会询问旧版共用的聊天资料要归属哪个面具。确认前可以取消；原资料不会被删除。切换完成后重新进入聊天首页。',
        '在新的面具里可以添加角色、配置对话与个性设置；切回之前的面具可继续原来的聊天。侧拉头像长按也能进入同一管理入口。',
        '导出与恢复备份前先确认当前面具。其他面具的备份不能直接覆盖当前面具；旧版未标记面具的备份请回到已选的原历史归属面具处理。'
      ],
      test:'用测试面具新增角色后切回原面具，检查原聊天、本人设定和图片仍保留；测试完可删除不用的面具定义，原历史不会自动清空。',
      href:'../chat/v21/home.html?page=me',action:'打开我的'
    },
    {
      id: 'chat-tools-settings', category:'聊天', title:'对话设置里的社交自动化与聊天工具',
      summary:'这里的「主动联系」「自然追问」「自动发动态」是不同功能；「足迹」「面具」「时刻」是跳转工具入口。',
      location:'聊天 → 角色详情 → 右上角「⋯」→ SOCIAL、CHAT TOOLS 分组。',
      steps:[
        '在 SOCIAL 分组查看「自动发动态」「主动联系」「自然追问」「自动评论我的动态」「自动互动」等选项。',
        '主动联系只在 MAOMAO 前台打开时检查，需要 API 额度；它不是锁屏后的系统推送。',
        '自然追问与主动联系独立：它是在你暂未回复时接续话题，你一回复便终止。',
        '在 CHAT TOOLS 分组可以打开「足迹」「时刻」；点击「面具」会进入我的个人资料统一管理，不再在对话设置中重复编辑。',
        '保存设置后，可到云端服务选择角色并测试系统通知。是否能在锁屏或关闭网页后收到，要看手机的实际通知。'
      ],
      test:'只检查开关和间隔能否保存；不要为测试而开启不想使用的自动化功能，也不要把前台运行当作后台推送通过。',
      href:'../chat/chat/chat.html', action:'打开聊天'
    }
  ];


  GUIDES = GUIDES.concat([
    {
      id:'composer-menu', category:'聊天', title:'聊天输入栏「＋」菜单：每个工具在哪',
      summary:'这是聊天输入栏旁边的功能菜单，不是右上角「对话设置」。把消息、媒体、互动和群聊工具分开说明。',
      location:'桌面 → 聊天 → 打开某个会话 → 底部输入栏左侧「＋」。',
      steps:[
        '打开一个聊天会话，找到屏幕底部输入栏左侧的「＋」，点一下展开功能面板。',
        '面板当前包含：表情包、奔赴、重玩、位置、纪念日、旁白动作、直播间、音乐、语音通话、视频通话、发红包、转账、图片、语音、名片、送礼物。',
        '群聊中还会出现群投票、群接龙、群通话等群聊专用入口；单聊里不会显示群聊专用工具。',
        '选中某个入口后按弹层提示完成操作；不确定某个入口用途时，先退出面板，不要用清空记录等设置项代替。'
      ],
      test:'依次打开「＋」面板，确认单聊和群聊可见项目不同；不发送任何消息也能正常关闭面板。',
      href:'../chat/chat/chat.html', action:'打开聊天'
    },
    {
      id:'stickers-manage', category:'角色', title:'表情包库：创建、导入和管理',
      summary:'表情包管理页维护可供聊天使用的表情库；角色专属收藏是在聊天表情库里另外完成的。',
      location:'聊天详情 → 底部「＋」→「表情包」→「管理 / 添加表情包」。',
      steps:[
        '在表情库面板底部点击「管理 / 添加表情包」，进入表情包库管理页。',
        '在管理页可创建新的表情包库；填写库名称后点「创建」。',
        '进入一个库，点添加表情；可从相册多选图片，也可粘贴图片 URL 导入。',
        '批量导入时，按页面要求为每张图片填写描述词；描述应说明表情含义，方便 AI 判断何时使用。',
        '返回聊天表情库，在「全部表情」中找到刚导入的图片，点「收藏给TA」才会放进当前角色的专属表情库。',
        '删除单张表情或整个库时需确认；如果索引未保存成功，原图片不会被删除。'
      ],
      test:'创建一个临时表情库，导入一张图片并填写描述；回到角色聊天收藏给角色 A，再确认角色 B 看不到 A 的收藏。',
      href:'../chat/sticker/sticker-manager.html', action:'打开表情包管理'
    },
    {
      id: 'role-profile', category:'角色', title:'角色库：创建角色和进入角色档案',
      summary:'「角色库」是独立桌面应用；「世界书」不是角色库。角色档案里可以管理头像、说话习惯、基本资料、人物关系和正式相遇经历。',
      location:'桌面 →「角色库」。',
      steps:[
        '打开桌面上的「角色库」图标，先查看角色列表。',
        '点某个角色卡片进入「Character」档案页；顶部显示当前角色名称。',
        '在档案中可以查看「头像收藏」和「配对头像」，继续向下可进入「基本资料与人设」「说话与行为习惯」「人物关系网络」「个人生活线」。',
        '点击 05 个人生活线中的记录可查看完整详情；通过邂逅正式加入角色库的角色，在 05 之后显示同款 06 相遇经历，点击进入独立页查看真实初遇及再次相遇。',
        '相遇记录区域是只读展示，打开档案不会自动创建或补写记录；可从详情页回到邂逅或查看该角色足迹。',
        '创建新主角色时，从角色列表页使用页面右上角的添加入口；完成资料后保存，再回到列表确认角色出现。',
        '多个主角色的档案、头像库和相遇经历必须分开测试，不要把不同角色的数据混在一起。'
      ],
      test:'选择两位角色，确认档案标题和数据分别对应当前角色；对有正式邂逅记录的角色，确认「相遇经历」目录与其他档案条目一致，点击后只显示真实记录。',
      href:'../worldbook/characters/characters.html', action:'打开角色库'
    },
    {
      id:'avatar-library-detail', category:'角色', title:'头像收藏：切换当前头像与移除旧头像',
      summary:'头像原图按角色独立存储。当前正在使用的头像不能直接移除，已配对头像也需要先解除配对。',
      location:'桌面 →「角色库」→ 角色档案 →「头像收藏」。',
      steps:[
        '在头像收藏标题旁点「添加头像」，从相册选择一张图片。',
        '等待图片加入当前角色的头像收藏；页面会显示已保存数量和当前头像状态。',
        '想更换头像时，在另一张头像卡片上选择设为当前头像。',
        '想移除头像时，先确认它不是当前头像，也不属于尚未解除的配对，然后再点「移除」。',
        '移除头像收藏不会删除已经发送到聊天里的图片消息。'
      ],
      test:'给角色添加第二张头像并切换当前头像，再检查旧头像是否仍留在收藏中；不要删除唯一头像。',
      href:'../worldbook/characters/characters.html', action:'打开角色档案'
    },
    {
      id:'image-privacy', category:'图片', title:'角色图库的私密、公开和删除',
      summary:'角色图库里的每张图片可单独设置可见状态；删除图库图片不会抹掉已发送到聊天里的消息图片。',
      location:'桌面 → 设置 →「角色生图与图库」→ 选择角色 →「角色图库」。',
      steps:[
        '先在顶部「选择角色」选中要管理的角色。',
        '使用「全部 / 私密 / 公开」筛选查看图片。',
        '每张图片旁边的隐私按钮会按当前状态显示「设为私密」或「设为公开」。',
        '删除图片前先确认选中的是正确角色和正确图片；页面会再次要求确认。',
        '生成图片时，场景补充会和最近 14 条文字聊天上下文一起发送给当前聊天 API 服务商，以组织画面。',
        '设为「私密」后，图片保留在图库里，角色不会自动选它发到聊天中。聊天里已经发出的图片可以在原会话中管理。',
      ],
      test:'使用测试图片核对公开与私密筛选。将测试图设为私密后，确认角色不会再自动发送这张图。',
      href:'../settings/settings.html?page=02&sub=role-images', action:'打开角色图库'
    },
    {
      id:'chat-memory-limit', category:'聊天', title:'对话设置：记忆条数与时间感知',
      summary:'记忆条数和时间感知都是当前角色的对话级设置，不会替你编辑角色长期记忆。',
      location:'聊天 → 角色详情 → 右上角「⋯」→ 对话设置。',
      steps:[
        '进入「记忆条数」设置卡，点击展开选项。',
        '当前可选 10、20、30、50 条；点选后即保存，无需再找保存按钮。',
        '找到「时间感知」，可以选择关闭、真实时间或虚拟时间；虚拟时间需要按页面要求填写。',
        '改完设置返回当前角色聊天，观察新回复是否按选项使用上下文和时间。',
        '本项只改变新一轮聊天上下文与时间提示，不会自动删除历史聊天消息。'
      ],
      test:'把记忆条数切换到 10，再切换到 20，重新进入设置页确认选择已保存。',
      href:'../chat/chat/chat.html', action:'打开聊天'
    },


    // 桌面应用逐项说明：数量由真实桌面决定，新增入口须同步教程与速查。
    {id:'app-theme-studio',category:'外观',title:'美化工作台',summary:'保留原雪景设计首页；进入章节后使用全局、聊天、桌面、素材和作品五个独立编辑范围。',location:'桌面 → 美化工作台。',steps:['进入聊天首页、详情或气泡；点击草稿预览的部位展开参数，预览可拖动缩放。 气泡未定制时显示新版纯文字原始样式；透明度可调至 0，只有明确应用才改变实际聊天。高级参数将排列间距、配色、形状描边、文字、尾巴、阴影、头像标签、时间已读、图片背景和装饰图分成十个可折叠区域；应用范围在预览前，独立选择我的/对方气泡，固定底部恢复、预设和保存。红包、转账仍直接进入新版消息组件编辑器。','全局外观与配色范围、桌面壁纸与布局独立；桌面管理小组件，素材管理字体图标。','展开预览下方「AI 样式代码」，点复制给 AI；把返回的 --ts-* CSS 直接粘贴到空白框，自动验证并更新预览。确认后点应用；每个区域有独立代码，不会改变其他区域。不含聊天内容或图片，文件导入导出仍可用。','小组件支持小、中、大真实桌面尺寸和九类构图，时钟、日期、日历只在可见时刷新；样式代码可一键复制、粘贴自动预览及文件导入导出，背景不透明度可设 0%，外边框可设 0px，透明无边框只改变样式。确认后保存作品再放置。','在作品收录已选方案；便携作品可含明确选择的图片和字体附件。','在主题商城的我的查看作品；导入不自动应用，确认范围后再应用。'],test:'应用与停用明确范围；验证真实资源保存、未选内容保留和聊天不串号。',href:'../theme-studio/workbench.html',action:'打开美化工作台'},
    {id:'app-tutorial',category:'入门',title:'教程',summary:'从这里查功能入口、一步一步跟着真实页面操作，并保存测试记录。',location:'桌面 → 教程。',steps:['打开教程，先看「最近更新」了解当前版本增加了什么。','通过分类或搜索找到功能，点「一步一步跟着做」进入单步引导。','每一步可以打开真实页面，在新标签页完成操作后切回教程继续。','测试后勾选「我已经在手机上实际测试过这一项」，遇到问题写备注并导出测试记录。'],test:'启动任意一项分步教程，前进和后退，再勾选一条测试状态，刷新页面确认进度保留。',href:'../tutorial/tutorial-v19-guide-v4.html',action:'打开教程'},
    {id:'app-inspect',category:'应用',title:'查手机',summary:'查看虚构角色的微信、朋友圈、浏览器、备忘录、钱包、音乐、地图、相册与设备剧情。支持角色许可、选择板块、单独刷新和按关系查看私密内容。',location:'桌面 → 查手机。',steps:['打开「查手机」后先选角色，进入该角色的虚构手机。','按照锁屏提示上滑或轻点，阅读角色的同意、犹豫或拒绝反馈；拒绝时不能强行进入。','勾选需要查看的板块，点「开始查看已选板块」，回到手机桌面后打开相应应用。','微信可以看具名联系人、撤回和已读未回，也可以以角色身份发送虚构消息；只有配置聊天 API 才会生成联系人回复。','在某个板块右上角点「刷新本板块」只更新该板块。未设置 API 时显示明确标记的本地剧情样例。','备忘录私密区和隐藏相册在角色许可、勾选相应板块后，点击查看已允许的内容，不用猜密码；可见范围仍随角色关系进度变化。','切换另一个角色检查聊天、秘密、相册与消费记录是否完全隔离；历史记录不会因自然跨天而直接清空。'],test:'选择两个角色分别打开，检查角色许可、5位以上联系人、10个板块、独立刷新、错误结果保留及跨角色记录隔离。此功能不读取真实通讯录、GPS 或支付记录。',href:'../inspect-phone/select.html',action:'打开查手机'},
    {id:'app-worldbook',category:'应用',title:'世界书',summary:'用于管理故事世界设定和可供角色引用的资料条目。',location:'桌面 → 世界书。',steps:['打开「世界书」，查看现有世界设定列表。','新增或编辑条目时，先写清条目标题、背景内容和触发线索，再保存。','返回角色聊天，用条目中明确的关键词验证上下文是否能引用该设定。'],test:'新增一条无敏感内容的测试设定，保存后重新进入世界书确认仍存在。',href:'../worldbook/worldbook/worldbook.html',action:'打开世界书'},
    {id:'app-memory',category:'应用',title:'记忆空间',summary:'查看和维护长期记忆；它与当前聊天窗口的最近消息条数不是同一设置。',location:'桌面 → 记忆。',steps:['打开「记忆空间」，确认当前所选角色。','点「记忆管理」可分别编辑当天卡片里的原文。删除整张卡片前请核对条数，原聊天记录会保留。','切换到另一个角色，确认两者记忆不混用。'],test:'分别查看两个角色的记忆列表，确认当前角色切换后内容随角色变化。',href:'../memory-space/memory-original-plus-v5.html',action:'打开记忆空间'},
    {id:'app-forum',category:'社交',title:'论坛',summary:'浏览帖子、话题和互动内容。',location:'桌面 → 论坛。',steps:['打开论坛首页，先认识顶部话题区和内容列表。','选择一条帖子进入详情，阅读正文和评论。','使用页面可见的发布或互动入口前，先确认当前账号/角色身份。'],test:'打开一条帖子详情再返回列表，确认详情正常显示且没有空白页。',href:'../forum/forum.html',action:'打开论坛'},
    {id:'app-wallet',category:'应用',title:'钱包',summary:'查看 MAOMAO 内的虚拟钱包和应用内模拟交易。',location:'桌面 → 钱包。',steps:['从桌面打开钱包查看本人的余额和交易信息。从查手机进入时只查看该角色的账本，身份无法确认时请返回重试。','在任何模拟交易前先阅读金额、用途和确认信息。','钱包是应用内模拟数据，不是真实银行账户，不会产生真实付款。'],test:'查看钱包首页及一条交易记录，不进行真实支付或输入银行卡信息。',href:'../wallet/wallet-satisfied-v1.html',action:'打开钱包'},
    {id:'app-music',category:'应用',title:'音乐',summary:'浏览音乐页面、推荐内容和最近播放。',location:'桌面 → 音乐。',steps:['打开音乐，查看推荐区域和「Recently played」等模块。','从页面可用的音乐条目进入播放或详情。','返回音乐页确认最近播放区域按页面实际数据更新。'],test:'打开音乐页并启动一个可用的示例条目，检查播放控件是否响应。',href:'../music/music.html',action:'打开音乐'},
    {id:'chat-interface-skin',category:'外观',title:'完整聊天换肤',summary:'选择不同原创聊天风格，返回、菜单、状态、加号、生成、发送可逐个更换显示文字或本地图标。',location:'美化工作台 → 聊天详情或聊天气泡 → 完整聊天换肤。',steps:['选择应用范围（全部、角色或群聊），展开快捷皮肤，点击选项即时预览。','点预览中的按钮或展开顶部/底部控件，选择跟随皮肤、原版文字、自定义文字或上传本地图标。','调整输入提示、括号分隔符、文字及图标尺寸。代码可复制、粘贴自动预览与文件交换，图片只保存本机。','明确应用后回到实际聊天，原按钮位置与功能、原聊天内容不变；停用恢复原配置。'],test:'保存一个角色的箭头返回、独立发送图标及输入提示，核对实际聊天和其他角色隔离。',href:'../theme-studio/chat-interface.html',action:'打开完整聊天换肤'},
    {id:'message-card-code',category:'外观',title:'消息组件 · 样式代码',summary:'红包、转账、语音等组件及动态装饰均支持纯参数代码交换。',location:'美化工作台 → 聊天 → 气泡与消息 → 消息组件。',steps:['基础、细节和样式代码默认折叠，点预览打开对应样式。','展开「AI 样式代码」，复制给 AI；直接粘贴返回代码便自动预览，也可导入或导出 JSON/TXT 文件。','代码不包含图片、素材引用、账号和角色资料；粘贴只更新当前组件和范围草稿，原本机图片保留。','头像框可上传大尺寸静态PNG/JPG/WebP，本地自动缩图与检测透明；原样、圆形、方形、圆角及本体/框图独立缩放，可主动选择可调圆孔/方孔，关闭恢复原图。智能适配与快捷预设不需要付费或上传网络。确认预览后明确应用，消息内容、金额及交易状态不变。'],test:'导入后未应用前聊天保持原状；应用后仅选定的组件和范围改变。',href:'../theme-studio/message-cards.html?workbench=1&from=workspace',action:'打开消息组件'},
    {id:'app-beauty',category:'外观',title:'深度 CSS（工作台工具）',summary:'原聊天美化入口已合并；保留历史 CSS 和可编辑源码。',location:'美化工作台 → 聊天 → 深度编辑 → 深度 CSS。',steps:['导入 CSS/TXT 或复制原稿，检查并编辑。','保存方案；明确选择兼容样式的应用范围。','停用后原配置恢复；历史原稿与记录保留。'],test:'检查应用后真实聊天样式，停用后恢复原配置。',href:'../beauty/beauty.html?workbench=1&panel=css',action:'打开深度 CSS'},
    {id:'app-theme-store',category:'外观',title:'主题商城',summary:'挑选并应用聊天列表主题、整套聊天主题、气泡预设和字体方案。',location:'桌面 → 主题商城。',steps:['打开主题商城，查看「聊天列表主题」「整套聊天主题」「聊天气泡预设」「字体方案」。','进入一个分类先预览，再选择需要的方案。','在「我的主题」里查看已保存或已应用的方案。'],test:'只切换一项主题方案，回到聊天列表和聊天详情检查；不满意就恢复原方案。',href:'../theme-store/theme-store.html',action:'打开主题商城'},
    {id:'app-characters',category:'角色',title:'角色库',summary:'创建和管理主角色，进入每个角色独立档案。',location:'桌面 → 角色库。',steps:['打开角色库，查看角色列表。','点开某个角色进入档案；可继续管理头像、基本资料、人设和说话习惯。','使用右上角添加入口创建新主角色，保存后回列表确认。'],test:'打开两位主角色档案，确认头像收藏和生活线数据各自独立。',href:'../worldbook/characters/characters.html',action:'打开角色库'},
    {id:'app-footprint',category:'角色',title:'角色足迹',summary:'按时间查看角色的行程和生活记录。',location:'桌面 → 角色足迹；也可从角色对话设置的 CHAT TOOLS → 足迹进入。',steps:['打开「角色足迹」，查看本周时间线和日期分组。','点开某条足迹记录，阅读当天行程和相关记忆。','切换角色或日期，查看对应记录是否更新。','点顶部图片选择本机照片，保存后重新进入仍显示该角色的图片；保存失败保留原图。'],test:'打开一条足迹详情再返回时间线，确认页面导航和日期显示正常。',href:'../chat/footprint/footprint.html',action:'打开角色足迹'},
    {id:'app-settings',category:'设置',title:'设置',summary:'管理 API、图片生成、语音和手机外观等全局配置。',location:'桌面 → 设置。',steps:['03 语音合成 → 自定义声音：选择免费内置声音，先点「下载语音包」，下载完再试听，保存绑定；也可选择本机声线。调整音高、语速、音量并试听；设备未安装时不会自动调用收费服务。','打开设置，先查看 API 设置区域。','进入 API 设置，按服务商要求配置聊天模型；要生图还需单独配置图片模型。','回到设置，打开「角色生图与图库」可为某个角色保存外貌、生成图片和管理图库。'],test:'检查设置页和 API 设置能否打开；不要把 API Key 写入教程备注。',href:'../settings/settings.html',action:'打开设置'},
    {id:'app-admin-center',category:'管理',title:'管理中心',summary:'只有登录并获得超级管理员授权的账号可以管理 MAOMAO 的账号与邀请码。',location:'桌面 → 管理中心（管理员专用）。',steps:['使用已有管理员账号登录；没有管理员权限的账号不能进入。','从桌面打开「管理中心」，确认账号状态、授权列表和审计入口是否正常显示。','先核对自己的登录身份；请勿为了试用而停用、重置、撤销或清空任何账号。'],test:'只有管理员能进入管理中心；普通账号不显示管理功能。熟悉界面时不用改动任何账号。',href:'../admin/admin-center.html',action:'打开管理中心'},
    {id:'app-finance',category:'应用',title:'记账',summary:'记录和回顾 MAOMAO 内的收支条目。',location:'桌面 → 记账。',steps:['打开记账页，查看最近交易列表。','按页面可见的新增入口填写一笔测试记录，再检查金额和分类。','确认新记录显示在最近交易中后再离开。'],test:'新增一笔可辨认的测试记录，确认列表出现；随后按页面功能清理测试数据。',href:'../wallet/finance.html',action:'打开记账'},
    {id:'app-takeout',category:'应用',title:'外卖',summary:'浏览菜单并体验应用内模拟点餐和结算。',location:'桌面 → 外卖。',steps:['打开外卖页面，先浏览店铺和菜品分类。','选一份测试商品，查看购物车的数量和金额变化。','结算前确认这是 MAOMAO 内模拟订单，不会向真实商家下单。'],test:'仅将商品加入购物车并核对金额；不填写真实地址、电话或支付信息。',href:'../wallet/takeout.html',action:'打开外卖'},
    {id:'app-couple',category:'社交',title:'情侣空间',summary:'与选定 AI 角色共同建立本机双人档案；邀请由角色人设决定接受或拒绝，不自动绑定。',location:'桌面 → 情侣空间 → 档案目录 → 发送双人同频邀请。',steps:['在邀请中选择实际角色，再确认发送；只有真实聊天卡片保存成功才显示待答复。','到对应聊天发送消息或点继续，让角色在这一轮自行决定；不额外自动调用模型。不回复、失败或者拒绝都不会绑定。','角色接受后显示双方、建立日期与共同档案。通过原编辑入口分别上传自己的照片或TA的情侣空间照片，不改变聊天头像。','未接受的邀请可撤回，7天未答复过期；已建立关系可解除，保留原档案、照片和聊天。'],test:'使用测试角色核对卡片、接受/拒绝和撤回；确认不同角色和账号不会串档。邀请仅限应用内 AI 角色，不是账号间真人交友。',href:'../couple/couple.html',action:'打开情侣空间'},
    {id:'app-growth',category:'应用',title:'共同成长',summary:'查看成长清单和一起解锁的项目。',location:'桌面 → 共同成长。',steps:['打开共同成长，查看「成长清单」和「一起解锁」。','选择一项适合的清单内容，按页面现有控件更新进度。','回到页面确认进度状态已更新。'],test:'完成一项可撤销的测试清单项，确认状态变化并记录结果。',href:'../growth/growth.html',action:'打开共同成长'},
    {id:'app-companion',category:'应用',title:'陪伴日历',summary:'查看日历、今天想聊的话题和重要日子。',location:'桌面 → 陪伴日历。',steps:['打开陪伴日历，查看今天日期和日历区域。','浏览「今天想聊什么」的提示。','进入「记住重要日子」区域，查看已保存的日期或按页面入口添加新日期。'],test:'查看一个已有日期提醒，确认日期和文字正常显示。',href:'../companion/companion.html',action:'打开陪伴日历'},
    {id:'cantonese-translation-1229',category:'聊天',title:'聊天 · 方言自动翻译',summary:'使用已配置模型自动翻译外语和明确识别出的方言。',location:'进入角色聊天。',steps:['角色发外语或识别到明确方言口语（例如粤语、川渝话）时，聊天在原文下方自动显示普通话译文。原文始终保留，长按菜单与原来一样。原本的普通话和普通话混品牌词不会自动翻译；无法判断的方言保留原文。翻译使用你已配置的模型。'],test:'让测试角色发送粤语或川渝口语，确认原文及普通话译文；普通话无需自动翻译。',href:'../chat/chat/chat.html',action:'打开聊天'},
    {id:'app-games',category:'应用',title:'游戏大厅',summary:'查看可玩的互动游戏和调查类工具。',location:'桌面 → 游戏大厅。',steps:['打开游戏大厅，查看默契猜词、调查工具箱等卡片。','选择一个游戏进入，先阅读页面规则再开始。','破解密码可选择3、4、5位难度；自制剧本编辑时新增场景后可选择跳转目标，删掉目标场景后需重新选择。','结束后返回大厅，确认进度或结果按页面提示保存。','侦探案件内的未提交调查文字会按当前账号、角色和案件保留。游戏结束后点「跟TA聊聊」，本局话题会带入聊天输入框，确认内容后再发送。'],test:'打开一个游戏并完成一次非破坏性练习，确认入口和返回流程正常。',href:'../games/games.html',action:'打开游戏大厅'},
    {id:'app-luckroom',category:'应用',title:'一点运气',summary:'和角色一起体验抽签、大转盘、78 张塔罗与今日运势。结果仅供娱乐参考。',location:'桌面 → 一点运气。',steps:['打开「一点运气」，可先选择一位角色，也可以选择独自游玩。','在「抽签」选择签筒并抽取；也能设置由你、角色或轮流抽签。','在「大转盘」中选择或编辑选项，点击旋转查看结果。','在「塔罗」中选择单张或过去／现在／未来三张牌阵，洗牌后点每张水晶牌翻开解读。','在「今日运势」查看娱乐化的今日卡片；通过历史记录检查不同角色的结果是否独立。'],test:'切换单张和三张塔罗，确认重新洗牌期间旧牌被隐藏、三张牌能分别翻开；切换角色后历史记录不串台。',href:'../luck-room/luck-room.html',action:'打开一点运气'},
    {id:'app-cafe',category:'应用',title:'咖啡馆',summary:'体验小店经营页面及经营事件。',location:'桌面 → 咖啡馆。',steps:['打开咖啡馆，查看「把一家小店，慢慢经营好」的首页内容。','按页面卡片进入经营项目或事件，先读清楚操作说明。','返回首页检查店铺状态或记录是否发生变化。'],test:'只进行一次低风险经营操作，检查页面响应及状态显示。',href:'../cafe/cafe.html',action:'打开咖啡馆'},
    {id:'app-live',category:'应用',title:'直播间',summary:'应用内虚构直播互动，当前角色依据人设接话，不是真实视频直播。',location:'桌面 → 直播间；也可从对应单聊打开。',steps:['从桌面先选择主播角色，或从对应单聊进入。','主动发送弹幕；主播忙时第二条草稿会保留。退出或退后台会取消未完成的接话，不自动重试。','按原背景入口上传图片，背景按角色保存；设置的媒体备份仅恢复本账号有效图片。','设置 → 高级工具 → API 调用记录查看直播间调用。分享是本机角色入口，不是公开直播。'],test:'选定角色后查看背景和草稿，进出直播间确认正常；观众与礼物为应用内模拟，真实模型测试会消耗用户额度。',href:'../companion/live.html',action:'打开直播间'},
    {id:'app-poster',category:'应用',title:'视觉档案',summary:'浏览保存的视觉海报与档案展示。',location:'桌面 → 视觉档案。',steps:['打开视觉档案，查看 VISUAL Archive 页面。','浏览已有视觉作品，选择一项打开详情。','返回列表检查作品卡片和图片是否正常载入。'],test:'打开一张已有视觉作品并返回，确认图片资源可正常显示。',href:'../poster/poster.html',action:'打开视觉档案'},
    {id:'app-library',category:'应用',title:'阅读',summary:'在书架中浏览和阅读书籍，并查看阅读设置。',location:'桌面 → 阅读。',steps:['本机导入后可在书架查看；旧存储冲突时保留原资料。阅读中切换模式、字号和段评仍定位到当前段落。','自动共读依明确授权与当日额度，只在阅读前台触发；离开或隐藏停止未完成请求。','全量或书架与阅读分类备份可以保存阅读位置和偏好，恢复旧档不重置已使用的当日额度。','打开阅读页，先查看「书架」中的书目。','点一本书进入阅读内容，按页面操作翻页或继续阅读。','需要调整阅读体验时打开页面内「设置」，完成后返回书架。'],test:'打开一本已有书并返回书架，确认书目和阅读位置仍正常。',href:'../library/library.html',action:'打开阅读'},
    {id:'app-envelope',category:'应用',title:'信封',summary:'为选定角色写下私人信件并查看往来信笺。',location:'桌面 → 信封。',steps:['打开信封，先在页面的「选择通信对象」处选择收信角色。','进入写信界面，填写信件内容和标题，再按页面保存或发送。','返回信封列表，检查信件是否归属于正确通信对象。','点信封观看开封、抽纸、展开过程；短信一页，长信轻触纸面两侧或左右滑动逐页阅读。'],test:'给测试角色写一封不含隐私的短测试信，确认收件角色正确。',href:'../envelope/envelope.html',action:'打开信封'},
    {id:'app-encounter',category:'应用',title:'邂逅',summary:'随机认识新人物，先收藏候选，再决定是否加入角色库；已有角色保持不变。',location:'桌面 → 邂逅；右上角「···」调整抽卡偏好。',steps:['打开邂逅，查看当前人物卡；向左滑动可跳过，向右滑动或点「收藏」可保留候选。','打开「候选收藏」查看已保存的人物；更换卡片不会把原角色库中的人设覆盖。','需要深入认识时从候选详情选择故事起点；只有主动确认创建后才将候选加入正式角色库。','返回「角色库」核对新角色与原有角色均正常；如果提示重名、保存失败或身份冲突，停止提交并记录报错。'],test:'收藏一位人物后重新打开候选收藏，可以再决定是否加入角色库。创建前先确认没有重名或重复的人物。',href:'../encounter/encounter.html',action:'打开邂逅',issue:true},
    {id:'app-diary',category:'应用',title:'日记',summary:'按日期写入和回顾日记记录。',location:'桌面 → 日记。',steps:['打开日记，首页日期按本机当天显示，查看日历和已有记录。历史记录仍保留原日期。','选择日期后查看当日条目；使用页面内编辑入口新建或修改记录。','若页面提供「让角色读读这一页」，先检查选定角色，再决定是否发送给角色阅读。'],test:'新增一条无隐私的测试日记，切换日期后再返回确认记录保留。',href:'../diary/diary-v19-hidden-functions-v4.html',action:'打开日记'},
    {id:'app-novel',category:'应用',title:'小说工坊',summary:'从作品书架进入作品设定、故事资料库、章节策划和读者来信。',location:'桌面 → 小说工坊。',steps:['打开小说工坊，查看「书架」和「所有作品」。','进入一部作品后，先补充「作品设定」和「故事资料库」。','按创作需要打开「章节策划台」或「读者来信」，不同工具负责不同环节。'],test:'创建一部测试作品并返回书架，确认作品卡片出现。',href:'../novel/workshop.html',action:'打开小说工坊'},
    {id:'app-travel',category:'应用',title:'触梦旅行',summary:'浏览目的地档案、即将出发和已经抵达的旅程。',location:'桌面 → 触梦旅行。',steps:['打开触梦旅行，查看「旅程档案」首页。','在目的地档案搜索框连续输入关键词，可清除搜索、切换分类，再选择想查看的目的地。','在「即将出发」与「已经抵达」区域查看旅程状态。'],test:'打开一个目的地详情再返回，确认卡片和介绍都能显示。',href:'../travel/dream-travel.html',action:'打开触梦旅行'},
    {id:'real-friends',category:'聊天',title:'真人好友与加密会话',summary:'通过好友码申请，双方同意并由管理员批准后可聊天。',location:'真人好友页。',steps:['在真人好友页生成好友码，只交给希望添加的人。也可在已登录的聊天首页添加菜单或侧栏快捷功能点「扫一扫」打开好友扫码页。','接受对方的好友申请并等待管理员批准。','打开好友的会话发送消息；需要时可移除、拉黑或举报。'],test:'在已开通真人好友的环境中确认好友关系后打开双方会话。',href:'../chat/contacts/real-friends.html',action:'打开真人好友'},
    {id:'app-date',category:'聊天',title:'线下模式',summary:'与选定角色进入线下剧情/赴约流程；它和线上聊天是不同场景。',location:'桌面 → 线下模式。',steps:['打开线下模式，先按页面提示选择一位角色。如果页面提示还没有可以约见的人，点「角色库」创建一位角色。','阅读当前场景内容，再使用页面里的剧情输入区域继续。','退出时使用页面内返回，回到桌面或角色入口。'],test:'只进入一个测试角色的场景并返回，确认角色选择和当前场景没有串号。',href:'../chat/date/date.html',action:'打开线下模式'},
    {id:'app-chat',category:'聊天',title:'聊天列表与角色会话',summary:'从聊天列表进入角色会话；底部「＋」工具与顶部「⋯」对话设置是两个不同入口。',location:'桌面 Dock → 聊天。',steps:['打开聊天列表，点一位角色进入单聊；群聊则从群聊入口进入。','底部输入栏左侧「＋」打开发送和互动工具菜单。','右上角「⋯」打开当前会话的对话设置。','切换角色时确认顶部名称和头像同步变化，再发送测试消息。','已开通的账号可从单聊「云端消息」填写允许上传的简介、设置时段，再开启角色问候。'],test:'在两个角色之间切换并分别发一条测试消息，确认消息和设置不串角色。',href:'../chat/v21/home.html',action:'打开聊天'},
    {id:'app-shop',category:'应用',title:'店铺',summary:'浏览 MAOMAO 应用内商店商品和分类。',location:'桌面 Dock → 店铺。',steps:['打开店铺，查看「热销榜 · TOP 4」和「全部商品」。','选择商品查看名称、价格和详情。','如要模拟购买，先确认余额和订单信息；不要填写真实支付资料。'],test:'查看一个商品详情并返回列表，不进行真实支付。',href:'../wallet/shop.html',action:'打开店铺'}
  ]);

  var FAQS = [
    ['底部「＋」和右上角「⋯」有什么区别？','底部「＋」是发送/互动工具菜单；右上角「⋯」进入当前角色的对话设置。两个入口不同，不要把一个当成另一个。'],
    ['多气泡在哪里设置？','聊天详情右上角「⋯」→ 对话设置 →「回复气泡模式」，可选单条、自动、连续多条。'],
    ['聊天顶部绿色小圆点和「正在输入…」分别表示什么？','绿色小圆点表示单聊处于空闲线上状态；回复进行中顶部显示「正在输入…」，角色名称保持不变。底部星星继续按钮处理中会暂时禁用，完成后恢复。'],
    ['角色表情为什么不显示？','先在「全部表情」点击表情卡片下方的「收藏给TA」，再切到「角色表情」查看；点图片本身会直接发送表情。'],
    ['头像收藏和角色图片图库是同一个东西吗？','不是。头像收藏和配对头像在桌面「角色库」的角色档案；生成图片的角色图库在桌面「设置」→「角色生图与图库」。'],
    ['角色为什么没有主动发来系统通知？','对话设置「主动联系」是 MAOMAO 前台检查。关闭网页后的问候需到设置 → 云端服务 → 云端推送独立授权角色简介，并确认服务端模型配置；免费测试不耗 AI。手机系统通知要另外开启权限。苹果需添加到主屏幕并授权，锁屏送达仍需真机确认。'],
    ['生成图片为什么失败？','需要有角色、固定外貌描述、有效 API Key 和单独配置的图片模型；聊天模型和图片模型是两项设置。'],
    ['角色没有自主发图怎么办？','先检查当前角色自己的角色图库是否有已保存图片，再用线上一对一聊天自然交流。自主发图不是每轮必发，群聊、旁白、静默回合和重生成不走这条路径。'],
    ['教程测试勾选保存在哪里？','保存在当前浏览器的本地教程进度键中，不会写入聊天记录或角色资料。换浏览器或清理站点数据后，测试勾选可能需要重新记录。'],
    ['标记为私密的角色图库图片会自动发送吗？','自主挑图只使用标记为「公开」的图片。发出前会再次检查图片状态。'],
    ['桌面找不到某个应用怎么办？','先左右翻页；若之前手动移除过应用，进入桌面编辑状态检查应用仓库。不要通过重置桌面来找图标。'],
    ['教程里的功能打不开怎么办？','在对应教程的测试备注记录入口、设备/浏览器、点击步骤和看到的现象，然后导出测试记录。不要把 API Key、密码或私人聊天内容写进备注。']
  ];

  var APPS = [
    ['查手机', 'inspect-phone/select.html', '查看和检查手机内容'],
    ['世界书', 'worldbook/worldbook/worldbook.html', '世界设定与条目'],
    ['记忆', 'memory-space/memory-original-plus-v5.html', '角色长期记忆'],
    ['论坛', 'forum/forum.html', '社区帖子与互动'],
    ['钱包', 'wallet/wallet-satisfied-v1.html', '钱包与虚拟交易'],
    ['音乐', 'music/music.html', '音乐播放器'],
    ['深度 CSS（工作台工具）', 'beauty/beauty.html?workbench=1&panel=css', '工作台内的兼容源码编辑入口'],
    ['美化工作台', 'theme-studio/workbench.html', '聊天与桌面设计、作品和收藏'],
    ['主题商城', 'theme-store/theme-store.html', '主题方案'],
    ['角色库', 'worldbook/characters/characters.html', '角色资料、头像收藏与配对'],
    ['角色足迹', 'chat/footprint/footprint.html', '角色相关足迹'],
    ['设置', 'settings/settings.html', 'API 与应用设置'],
    ['管理中心', 'admin/admin-center.html', '仅管理员使用的账号与授权管理'],
    ['教程', 'tutorial/tutorial-v19-guide-v4.html', '逐步学习、练习与测试记录'],
    ['记账', 'wallet/finance.html', '账目记录'],
    ['外卖', 'wallet/takeout.html', '外卖模拟应用'],
    ['情侣空间', 'couple/couple.html', '共同空间'],
    ['共同成长', 'growth/growth.html', '成长记录'],
    ['陪伴日历', 'companion/companion.html', '陪伴日历'],
    ['游戏大厅', 'games/games.html', '游戏入口'],
    ['一点运气', 'luck-room/luck-room.html', '抽签、转盘、塔罗与今日运势'],
    ['咖啡馆', 'cafe/cafe.html', '咖啡馆'],
    ['直播间', 'companion/live.html', '直播间'],
    ['视觉档案', 'poster/poster.html', '视觉资料'],
    ['阅读', 'library/library.html', '阅读与书架'],
    ['信封', 'envelope/envelope.html', '私人信件'],
    ['邂逅', 'encounter/encounter.html', '人物抽卡、候选收藏与加入角色库'],
    ['日记', 'diary/diary-v19-hidden-functions-v4.html', '日记记录'],
    ['小说工坊', 'novel/workshop.html', '小说创作'],
    ['触梦旅行', 'travel/dream-travel.html', '旅行探索'],
    ['线下模式', 'chat/date/date.html', '线下剧情与赴约'],
    ['聊天', 'chat/v21/home.html', '聊天列表与角色会话'],
    ['店铺', 'wallet/shop.html', '应用内商店']
  ];

  var categories = ['全部', '入门', '聊天', '角色', '图片', '设置', '外观', '社交', '应用'];
  var activeCategory = '全部';
  var progress = loadProgress();

  function $(id) { return document.getElementById(id); }
  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (char) {
      return ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[char];
    });
  }
  function loadProgress() {
    try {
      var parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (error) { return {}; }
  }
  function saveProgress() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(progress)); } catch (error) {}
    refreshProgress();
  }
  function entryState(id) {
    if (!progress[id] || typeof progress[id] !== 'object') progress[id] = {};
    return progress[id];
  }
  function renderUpdates() {
    $('guideVersion').textContent = GUIDE_VERSION;
    $('footerVersion').textContent = GUIDE_VERSION;
    var published = OFFICIAL_RELEASE_NOTES.filter(function (release) {
      return release && release.approved === true &&
        release.status === 'published' && release.version &&
        release.date && Array.isArray(release.highlights);
    });
    var beta = PUBLISHED_BETA_NOTES.map(function (item) {
      return '<article class="release-entry"><div class="release-status">' +
        escapeHtml(item.date) + '</div><h3>' + escapeHtml(item.title) +
        '</h3><ul><li>' + escapeHtml(item.text) + '</li></ul></article>';
    }).join('');
    var newest = published[0];
    $('updatesDate').textContent = newest
      ? ('VERSION ' + newest.version + ' / ' + newest.date)
      : (beta ? '内测更新' : 'PUBLIC RELEASE NOTES');
    if (!newest) {
      $('updateList').innerHTML = beta ||
        '<div class="release-empty">' +
          '<div class="release-status">NO PUBLIC RELEASE YET · 尚未发布</div>' +
          '<h3>有新的功能更新或问题修复时，会在这里说明。</h3>' +
          '<p>这里仅记录正式版本的重要新功能、核心体验改进与安全稳定性更新。' +
          '具体玩法请查看对应分类。</p>' +
        '</div>';
      return;
    }
    $('updateList').innerHTML = beta + published.map(function (release) {
      return '<article class="release-entry">' +
        '<div class="release-status">PUBLIC RELEASE / ' + escapeHtml(release.version) +
          ' · ' + escapeHtml(release.date) + '</div>' +
        '<h3>' + escapeHtml(release.title || '版本更新') + '</h3>' +
        '<ul>' + release.highlights.slice(0, 4).map(function (item) {
          return '<li>' + escapeHtml(item) + '</li>';
        }).join('') + '</ul></article>';
    }).join('');
  }
  function renderFilters() {
    $('guideFilters').innerHTML = categories.map(function (name) {
      return '<button type="button" class="filter" data-category="' + escapeHtml(name) + '" aria-pressed="' +
        (name === activeCategory ? 'true' : 'false') + '">' + escapeHtml(name) + '</button>';
    }).join('');
  }
  function matchesGuide(guide, query) {
    if (activeCategory !== '全部' && guide.category !== activeCategory) return false;
    if (!query) return true;
    var haystack = [guide.title, guide.summary, guide.location, guide.test].concat(guide.steps || []).join(' ').toLowerCase();
    return haystack.indexOf(query) !== -1;
  }
  function targetLabel(raw) {
    var matches = String(raw || '').match(/[「“"]([^」”"]+)[」”"]/g);
    if (matches && matches.length) return matches[matches.length - 1].replace(/[「」“”"]/g, '');
    var words = String(raw || '').split(/[，。；：]/);
    return (words[0] || '当前操作').slice(0, 22);
  }
  function stepState(guide) {
    var state = entryState(guide.id);
    if (!Array.isArray(state.walked)) state.walked = [];
    return state;
  }
  var activeWalkthrough = null;
  var activeStepIndex = 0;

  function guideCard(guide, index) {
    var state = entryState(guide.id);
    var checked = state.done === true;
    var note = state.note == null ? (guide.defaultNote || '') : String(state.note);
    var walked = Array.isArray(state.walked) ? state.walked.length : 0;
    var status = guide.issue
      ? '<span class="status issue">使用提醒</span>'
      : '<span class="status">阅读指南</span>';
    var stepCount = (guide.steps || []).length;
    var open = guide.href
      ? '<a class="open-link" href="' + escapeHtml(guide.href) +
          '" target="_blank" rel="noopener">' +
          escapeHtml(guide.action || '打开功能') + '</a>'
      : '';
    var number = String(index + 1).padStart(2, '0');
    return '<article class="guide-card" data-guide-id="' + escapeHtml(guide.id) + '">' +
      '<details class="guide-sheet"><summary class="guide-top">' +
      '<span class="guide-index">' + number + '</span>' +
      '<span class="guide-title-wrap"><span class="guide-category">' +
        escapeHtml(guide.category.toUpperCase()) +
      '</span><span class="guide-title">' + escapeHtml(guide.title) +
      '</span><span class="guide-summary">' + escapeHtml(guide.summary) + '</span></span>' +
      '<span class="guide-read">阅读</span></summary>' +
      '<div class="guide-details"><div class="guide-location"><b>操作入口</b>' +
        escapeHtml(guide.location) + '</div>' +
      '<p class="guide-step-meta">' + stepCount + ' 个分步操作 · 已阅读 ' +
        walked + ' 步</p>' +
      '<div class="guide-actions"><button class="start-guide" type="button" data-start-guide="' +
        escapeHtml(guide.id) + '">开始逐步阅读</button>' + open + '</div>' +
      '<div class="test-box"><div class="test-title">个人验证与笔记　' + status + '</div>' +
      '<p class="test-description">' +
        escapeHtml(guide.test || '按步骤打开功能并确认页面正常。') + '</p>' +
      '<label class="test-mark"><input type="checkbox" data-done="' +
        escapeHtml(guide.id) + '"' + (checked ? ' checked' : '') +
        '> 我已在自己的设备上完成检查</label>' +
      '<textarea class="note" data-note="' + escapeHtml(guide.id) +
        '" rows="2" placeholder="随手记下操作结果和问题">' +
        escapeHtml(note) + '</textarea></div></div></details></article>';
  }
  function renderGuides() {
    var query = String($('guideSearch').value || '').trim().toLowerCase();
    var found = GUIDES.filter(function (guide) { return matchesGuide(guide, query); });
    $('visibleCount').textContent = found.length + ' 项教程';
    $('guideGrid').innerHTML = found.length
      ? found.map(guideCard).join('')
      : '<div class="empty">没有找到匹配的教程。试试功能名称或入口关键词。</div>';
    refreshProgress();
  }
  function renderApps() {
    var query = String($('guideSearch').value || '').trim().toLowerCase();
    var found = APPS.filter(function (app) {
      return !query || app.join(' ').toLowerCase().indexOf(query) !== -1;
    });
    $('appDirectory').innerHTML = found.map(function (app) {
      var guide = GUIDES.find(function (item) { return item.id.indexOf('app-') === 0 && item.href === '../' + app[1]; });
      var tutorialButton = guide
        ? '<button type="button" class="app-guide-btn" data-start-guide="' + escapeHtml(guide.id) + '">分步教程</button>'
        : '';
      return '<div class="app-link"><a class="app-open" href="../' + escapeHtml(app[1]) + '" target="_blank" rel="noopener"><strong>' + escapeHtml(app[0]) +
        '</strong><span>' + escapeHtml(app[2]) + '</span></a>' + tutorialButton + '</div>';
    }).join('') || '<div class="empty">没有匹配的桌面应用。</div>';
  }
  function renderFaqs() {
    var query = String($('guideSearch').value || '').trim().toLowerCase();
    var found = FAQS.filter(function (faq) { return !query || (faq[0] + ' ' + faq[1]).toLowerCase().indexOf(query) !== -1; });
    $('faqList').innerHTML = found.map(function (faq) {
      return '<details class="faq-item"><summary>' + escapeHtml(faq[0]) + '</summary><p>' + escapeHtml(faq[1]) + '</p></details>';
    }).join('') || '<div class="empty">没有匹配的常见问题。</div>';
  }
  function refreshProgress() {
    var done = GUIDES.filter(function (guide) { return progress[guide.id] && progress[guide.id].done === true; }).length;
    var total = GUIDES.length;
    $('testCount').textContent = done + ' / ' + total + ' 已测试';
    $('progressFill').style.width = (total ? (done / total * 100) : 0) + '%';
  }
  function saveWalkthroughState() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(progress)); } catch (error) {}
    refreshProgress();
  }
  function renderWalkthrough() {
    if (!activeWalkthrough) return;
    var guide = activeWalkthrough;
    var steps = guide.steps || [];
    if (!steps.length) return;
    activeStepIndex = Math.max(0, Math.min(activeStepIndex, steps.length - 1));
    var raw = steps[activeStepIndex];
    var text = typeof raw === 'string' ? raw : String(raw.text || raw.instruction || '');
    var target = typeof raw === 'object' && raw.target ? raw.target : targetLabel(text);
    var route = String(guide.location || '').split(/\s*→\s*/).filter(Boolean);
    $('walkTitle').textContent = guide.title;
    $('walkStepCount').textContent = 'PAGE ' + (activeStepIndex + 1) + ' / ' + steps.length;
    $('walkPercent').textContent = Math.round((activeStepIndex + 1) / steps.length * 100) + '%';
    $('walkProgressBar').style.width = ((activeStepIndex + 1) / steps.length * 100) + '%';
    $('walkRoute').innerHTML = route.map(function (part, index) {
      return (index ? '<span class="walk-route-separator" aria-hidden="true">/</span>' : '') +
        '<span class="walk-route-chip">' + escapeHtml(part) + '</span>';
    }).join('');
    $('walkPhoneTarget').textContent = target.slice(0, 15);
    $('walkVisualTarget').textContent = target;
    $('walkStepTitle').textContent = 'STEP ' + String(activeStepIndex + 1).padStart(2, '0');
    $('walkStepCopy').textContent = text;
    $('walkStepTip').textContent = typeof raw === 'object' && raw.tip
      ? String(raw.tip) : '按当前步骤操作真实页面。若页面上的按钮名称或布局与这里不同，先不要猜，记录差异并在对应教程卡片里备注。';
    $('walkPractice').textContent = guide.test || '按本教程的入口完成一次无风险检查，并确认页面能正常返回。';
    var state = stepState(guide);
    $('walkStepDone').checked = state.walked.indexOf(activeStepIndex) !== -1;
    $('walkPrevious').disabled = activeStepIndex === 0;
    $('walkNext').textContent = activeStepIndex === steps.length - 1 ? '完成引导' : '下一步';
    $('walkOpenPage').href = guide.href || '../index.html';
  }
  // The book is a live reader: updating a chapter's progress must not
  // rebuild the whole list and collapse the chapter the user was reading.
  function refreshChapterProgress(guide) {
    if (!guide || !$('guideGrid')) return;
    var sheet = $('guideGrid').querySelector('[data-guide-id="' + guide.id + '"]');
    var counter = sheet && sheet.querySelector('.guide-step-meta');
    if (!counter) return;
    var state = stepState(guide);
    counter.textContent = (guide.steps || []).length + ' 个分步操作 · 已阅读 ' +
      state.walked.length + ' 步';
  }

  function startGuide(id) {
    var guide = GUIDES.find(function (item) { return item.id === id; });
    if (!guide) return;
    activeWalkthrough = guide;
    var state = stepState(guide);
    activeStepIndex = Number.isInteger(state.lastStep) ? state.lastStep : 0;
    $('walkthroughModal').hidden = false;
    renderWalkthrough();
  }
  function closeGuide() {
    if (activeWalkthrough) {
      var state = stepState(activeWalkthrough);
      state.lastStep = activeStepIndex;
      saveWalkthroughState();
    }
    $('walkthroughModal').hidden = true;
    activeWalkthrough = null;
  }
  function moveWalkthrough(delta) {
    if (!activeWalkthrough) return;
    var state = stepState(activeWalkthrough);
    if (delta > 0 && activeStepIndex >= activeWalkthrough.steps.length - 1) {
      state.learned = state.walked.length === activeWalkthrough.steps.length;
      state.lastStep = activeStepIndex;
      saveWalkthroughState();
      refreshChapterProgress(activeWalkthrough);
      closeGuide();
      return;
    }
    activeStepIndex = Math.max(0, Math.min(activeWalkthrough.steps.length - 1, activeStepIndex + delta));
    state.lastStep = activeStepIndex;
    saveWalkthroughState();
    renderWalkthrough();
    refreshChapterProgress(activeWalkthrough);
  }

  function exportProgress() {
    var lines = ['MAOMAO 手机测试记录', '指南版本：' + GUIDE_VERSION, '导出时间：' + new Date().toLocaleString(), ''];
    GUIDES.forEach(function (guide) {
      var state = progress[guide.id] || {};
      lines.push((state.done ? '[已测试] ' : '[待测试] ') + guide.title);
      lines.push('入口：' + guide.location);
      if (state.note) lines.push('备注：' + state.note);
      if (guide.issue) lines.push('状态：待真机复测（已加导航兜底，尚未验证结果）');
      lines.push('');
    });
    var blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'MAOMAO-手机测试记录-' + new Date().toISOString().slice(0, 10) + '.txt';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  $('guideFilters').addEventListener('click', function (event) {
    var button = event.target.closest('[data-category]');
    if (!button) return;
    activeCategory = button.getAttribute('data-category');
    renderFilters();
    renderGuides();
  });
  $('guideSearch').addEventListener('input', function () { renderGuides(); renderApps(); renderFaqs(); });
  $('guideGrid').addEventListener('click', function (event) {
    var start = event.target.closest('[data-start-guide]');
    if (start) startGuide(start.getAttribute('data-start-guide'));
  });
  $('appDirectory').addEventListener('click', function (event) {
    var start = event.target.closest('[data-start-guide]');
    if (start) startGuide(start.getAttribute('data-start-guide'));
  });
  $('walkClose').addEventListener('click', closeGuide);
  $('walkPrevious').addEventListener('click', function () { moveWalkthrough(-1); });
  $('walkNext').addEventListener('click', function () { moveWalkthrough(1); });
  $('walkStepDone').addEventListener('change', function () {
    if (!activeWalkthrough) return;
    var state = stepState(activeWalkthrough);
    var index = state.walked.indexOf(activeStepIndex);
    if (this.checked && index === -1) state.walked.push(activeStepIndex);
    if (!this.checked && index !== -1) state.walked.splice(index, 1);
    saveWalkthroughState();
    refreshChapterProgress(activeWalkthrough);
  });
  $('walkthroughModal').addEventListener('click', function (event) {
    if (event.target === $('walkthroughModal')) closeGuide();
  });
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && !$('walkthroughModal').hidden) closeGuide();
  });
  $('guideGrid').addEventListener('change', function (event) {
    var checkbox = event.target.closest('[data-done]');
    if (checkbox) {
      entryState(checkbox.getAttribute('data-done')).done = checkbox.checked;
      saveProgress();
      return;
    }
    var note = event.target.closest('[data-note]');
    if (note) {
      entryState(note.getAttribute('data-note')).note = note.value;
      saveProgress();
    }
  });
  $('guideGrid').addEventListener('input', function (event) {
    var note = event.target.closest('[data-note]');
    if (!note) return;
    entryState(note.getAttribute('data-note')).note = note.value;
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(progress)); } catch (error) {}
  });
  $('exportTests').addEventListener('click', exportProgress);
  $('resetTests').addEventListener('click', function () { $('resetModal').hidden = false; });
  $('cancelReset').addEventListener('click', function () { $('resetModal').hidden = true; });
  $('confirmReset').addEventListener('click', function () {
    progress = {};
    try { localStorage.removeItem(STORAGE_KEY); } catch (error) {}
    $('resetModal').hidden = true;
    renderGuides();
    refreshProgress();
  });
  $('resetModal').addEventListener('click', function (event) {
    if (event.target === $('resetModal')) $('resetModal').hidden = true;
  });

  renderUpdates();
  renderFilters();
  renderGuides();
  renderApps();
})();
