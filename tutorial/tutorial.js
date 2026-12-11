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

  // Task/PR change history is separate from official product release notes.
  // A QA-pending entry documents the guide update without claiming phone acceptance.
  var GUIDE_UPDATES = [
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
      "title": "番外剧场与隐藏故事设置（QA 待验收）",
      "summary": "角色线上单聊中的独立番外；先选择预设主题或自定义故事，设置默认折叠，不干扰主线聊天或长期记忆。",
      "location": "桌面 → 聊天 → 打开一位角色的单聊 → 输入栏「＋」→「番外」→ 故事页面「···」。",
      "steps": [
        "进入一对一角色聊天，点底部「＋」，选择「番外」；群聊与未登录的错误账号环境不应显示该入口。",
        "选择番外主题并预览，或者填写自定义故事；点故事页的「···」展开隐藏的「故事设置」。",
        "在「记忆方式」中选「不带记忆」或「参考角色记忆」，并可将「对话篇幅」设为短篇 40 条、中篇 80 条、长篇 100 条。",
        "角色人设始终保留；可选记忆只用于这篇番外，不允许写入原聊天、长期记忆或钱包。保存失败或设置未安全读取时，应阻止按错误偏好开始生成。",
        "先用测试角色验证番外创建、目录、恢复阅读和删除确认；没有完成真实手机验收前，不能当作成功，不要把测试保存结果误报成正式验收。"
      ],
      "test": "在唯一隔离 QA 里创建一篇短篇，再关闭重进确认目录与设置仍在；验证不带记忆/参考角色记忆切换不影响主线聊天和记忆。",
      "href": "../chat/chat/chat.html",
      "action": "打开聊天",
      "issue": true,
      "defaultNote": "番外页面仍待 Vite/Chromium/Android/iPhone 验收；发现保存失败、账号不一致或主线记录变化时停止操作。"
    },
    {
      "id": "account-qa",
      "category": "设置",
      "title": "账号与管理员中心（QA 待验收）",
      "summary": "从已有账号登录入口进入，查看永久账号 ID、设备、会话以及管理员权限；该功能仍须经过独立 QA 验收。",
      "location": "账号入口 → 已有账号 · 登录；登录后桌面 → 设置 → 顶部账号 → 账号管理。",
      "steps": [
        "在隔离测试版使用已有测试账号，选「已有账号 · 登录」；不要为了测试重新注册或覆盖管理员 001。",
        "登录后打开「设置」，点击顶部账号信息进入「账号管理」，检查永久 ID、登录设备、登录会话及退出入口。",
        "管理员中心只有受服务器授权的管理员会话能访问；不能仅根据页面是否显示按钮判断权限安全。",
        "本机备份不等于云端账号的可恢复备份。原密码登录、跨账号隔离、回滚与 Android/iPhone 真机均需要独立验收。"
      ],
      "test": "仅在隔离 QA 环境使用测试账号检查登录、账号资料和退出；不得对正式账号执行停用、重置或清空。",
      "href": "../account/index.html",
      "action": "打开账号入口",
      "issue": true,
      "defaultNote": "账号安全与生产切换未完成完整验收。发现账号不一致时立即停止，不尝试清空或重新创建管理员。"
    },
    {
      id: 'desktop', category: '入门', title: '桌面、翻页与应用入口',
      summary: '先认识桌面图标、页面翻页和编辑模式。新应用会自动出现在桌面，不需要重新摆放旧图标。',
      location: '小手机首页桌面。每个图标都可以点击进入对应应用。',
      steps: [
        '点击桌面图标打开应用；左右滑动桌面可切换页面。',
        '长按桌面空白处或图标进入编辑状态，可以拖动应用、调整位置。',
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
        '注意：已增加直接跳转兜底，并把对话设置页加入 PWA 缓存；此前的手机打不开反馈仍需在安装版和普通浏览器分别实测，暂不宣称已修复。'
      ],
      test: '连续打开两个不同角色的对话设置，确认页面能进入，且各角色设置不会串到另一个角色。',
      href: '../chat/chat/chat.html', action: '打开聊天', issue: true,
      defaultNote: '已增加直达跳转和 PWA 缓存；此前手机反馈尚未完成真机复测，请记录浏览器类型、是否安装 PWA、点击后地址栏变化和页面表现。'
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
        'R91 首次加载只重置这两个组件的预览图片，不清除明信片头像、名称、签名或其他桌面数据。'
      ],
      test: '分别点击明信片背景和拍立得照片区域，选择两张测试图片；刷新桌面确认两张图片都保留且清晰。检查头像、名称、签名和其他桌面组件没有被重置。',
      href: '../index.html', action: '返回桌面', issue: true,
      defaultNote: '图片组件更新仍待 R91 的 Android/iPhone 真机验收；只使用测试图片验证上传和更换。'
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
        '没有上传背景时，点击聊天列表顶部浅灰封面区域选择图片。上传后按原图显示，不会加模糊或白雾。',
        '首页 [ SEARCH ] 原地打开半透明搜索层，点击 [ CLOSE ] 返回列表；对话记录搜索仍可独立打开。进入聊天详情，点 [ + ] 打开 Action Matrix，PHOTO 为相册、VIDEO 为视频，点 [ TRANSLATE ] 切换中文，更多功能折叠在 MORE 内；群聊专属功能只在群聊显示。'
      ],
      test: '用测试角色依次验证置顶、未读、免打扰和删除确认；删除后检查聊天历史仍存在。再上传一张测试背景，确认清晰显示且返回后仍可使用。',
      href: '../chat/chat/chat.html', action: '打开聊天', issue: true,
      defaultNote: '本功能仍待 R91 的 Chromium 与 Android/iPhone QA 验收；不要用唯一真实聊天进行删除测试。'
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
        '打开「主动联系」，可选最短联系间隔：24 / 48 / 72 小时。',
        '页面说明：主动联系只在 MAOMAO 前台打开时检查，需要 API；至少安静 8 小时，每天全局最多一次判断。',
        '「自然追问」是另一个独立开关，最多三次；你一回复就终止，默认关闭。',
        '这两个功能都不等于手机后台 Web Push。锁屏、关闭网页后的真实通知还需要单独完成推送链路和真机验收。'
      ],
      test: '先确认开关和间隔能保存；不要只凭页面显示「已开启」就认定后台主动消息或系统通知已通过。',
      href: '../chat/chat/chat.html', action: '打开聊天', issue: true
    },
    {
      id: 'chat-history-recovery', category: '聊天', title: '聊天中断和保存失败时怎么处理',
      summary: '单聊回复中途离开页面后，重新打开原会话可恢复已记录的可见片段。恢复不会再次发起模型请求。',
      location: '桌面 → 聊天 → 打开原会话。',
      steps: [
        '如果看到「保存状态无法确认」，先刷新并检查最后一条记录。确认记录不存在后再重试，避免重复发图或发消息。',
        '如果切换页面时单聊回复尚未结束，返回原会话查看已经恢复的文字。再次刷新时同一片段只会保留一次。',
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
      href: '../settings/image-generation.html', action: '打开角色生图'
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
      id: 'backup-integrity', category: '设置', title: '数据备份与恢复（QA 待验收）',
      summary: '整机备份会带上图片、音频和字体的原始字节与引用，并在导出时生成完整性清单；导入前先校验，失败不会清空现有数据。',
      location: '桌面 →「设置」→「数据备份与恢复」→ 导出全量备份 / 恢复数据。',
      steps: [
        '导出时等待完成提示。若提示“部分备份（不完整）”或列出缺少的音频、图片、字体，不要把这个文件当作可靠备份。',
        '完整的备份在文件内应有 __backup.complete 为 true 和 manifest 清单；清单记录 localStorage 键、各数据库版本、记录数与账号归属。',
        '恢复前会先校验整个文件。损坏的 base64、重复主键、缺少二进制、数量不符或来自更新版本的数据库会被拒绝，现有数据不会被清空。',
        '校验通过后会为 localStorage 和将被覆盖的 IndexedDB 建立本机恢复点；恢复失败会自动回滚。',
        '备份属于另一个账号时会要求再次确认；不确定时取消，避免把别人的数据恢复到当前账号。',
        '测试备份恢复只使用合成数据或隔离 QA，不要把真实聊天、角色资料或生产账号当作试验对象。'
      ],
      test: '在隔离 QA 导出一次完整备份，确认文件内 complete 为 true 且 manifest 存在；再故意损坏图片 blob 后导入，确认被拒绝且现有聊天与媒体没有变化。',
      href: '../settings/settings.html', action: '打开设置', issue: true,
      defaultNote: '备份恢复仍待真实手机与浏览器完整验收；未完成前不要用生产数据做恢复演练。'
    },
    {
      id: 'chat-style', category: '外观', title: '聊天美化与主题商城',
      summary: 'Archive V19 是聊天唯一启用的界面；旧主题选择仅作历史保留，不会恢复旧布局。',
      location: '桌面 →「聊天美化」或「主题商城」。',
      steps: [
        '打开聊天，确认首页、对话及其他聊天页面都采用 V19。',
        '旧版美化设置和角色资料仍保留，不同角色的聊天数据不得因界面更新而互相覆盖。',
        '旧微信、iMessage、QQ 等聊天主题已经退役，不再切换为旧界面。',
        '聊天页面显示异常时，先记录具体页面、主题名称和操作步骤，再反馈问题。'
      ],
      test: '使用已有旧主题记录的测试账号，刷新聊天列表与详情，确认仍显示 V19，原有角色资料与历史聊天不丢失。',
      href: '../beauty/beauty.html', action: '打开聊天美化'
    },
    {
      id: 'forum-moments', category: '社交', title: '论坛与聊天时刻',
      summary: '论坛是独立社区应用；聊天相关动态和时刻从聊天设置中的工具入口进入。',
      location: '桌面 →「论坛」；聊天相关时刻可从聊天 →「⋯」→ 对话设置 → CHAT TOOLS 进入。',
      steps: [
        '点桌面「论坛」查看帖子、内容详情和个人相关页面。',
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
        '正式通过邂逅加入角色库的角色，会在档案中显示默认折叠的「相遇经历」；展开后查看该角色真实记录。',
        '如果桌面图标曾被手动移除，可进入桌面编辑模式检查应用仓库；不要为了找入口重置整个桌面布局。',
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
      defaultNote: '跨账号与跨标签同步已在桌面 Chromium 手机视口验证；Android/iPhone 真机、已安装 PWA 的离线升级仍需实测。'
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
        '返回聊天表情库，在「全部表情」中找到刚导入的图片，点「收藏给TA」才会放进当前角色的专属表情库。'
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
        '通过邂逅正式加入角色库的角色，会在 05 个人生活线之后显示编号 06 的「相遇经历」；展开后查看该角色真实的初次相识与再次相遇记录。',
        '相遇记录区域是只读展示，打开档案不会自动创建或补写记录；可从展开区域回到邂逅或查看该角色足迹。',
        '创建新主角色时，从角色列表页使用页面右上角的添加入口；完成资料后保存，再回到列表确认角色出现。',
        '多个主角色的档案、头像库和相遇经历必须分开测试，不要把不同角色的数据混在一起。'
      ],
      test:'选择两位角色，确认档案标题和数据分别对应当前角色；对有正式邂逅记录的角色，确认「相遇经历」默认折叠，展开后只显示真实记录。',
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
      href:'../settings/image-generation.html', action:'打开角色图库'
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
    {
      id:'chat-tools-settings', category:'聊天', title:'对话设置里的社交自动化与聊天工具',
      summary:'这里的「主动联系」「自然追问」「自动发动态」是不同功能；「足迹」「面具」「时刻」是跳转工具入口。',
      location:'聊天 → 角色详情 → 右上角「⋯」→ SOCIAL、CHAT TOOLS 分组。',
      steps:[
        '在 SOCIAL 分组查看「自动发动态」「主动联系」「自然追问」「自动评论我的动态」「自动互动」等选项。',
        '主动联系只在 MAOMAO 前台打开时检查，需要 API 额度；它不是锁屏后的系统推送。',
        '自然追问与主动联系独立：它是在你暂未回复时接续话题，你一回复便终止。',
        '在 CHAT TOOLS 分组可以打开「足迹」「面具」「时刻」等关联页面。',
        '设置保存不等于后台推送验收；关闭网页或锁屏后是否收到通知，需要单独做真实设备测试。'
      ],
      test:'只检查开关和间隔能否保存；不要为测试而开启不想使用的自动化功能，也不要把前台运行当作后台推送通过。',
      href:'../chat/chat/chat.html', action:'打开聊天'
    },

    // 桌面应用逐项说明：数量由真实桌面决定，新增入口须同步教程与速查。
    {id:'app-theme-studio',category:'外观',title:'主题工作台',summary:'直接在手机上制作聊天列表、聊天详情与气泡样式，先预览再应用，不影响其他应用。',location:'桌面 → 主题工作台。',steps:['从桌面打开「主题工作台」，上方是固定的聊天预览，下方可以手指上下滚动调节。','选「聊天主页」可以调封面、音乐舱、聊天卡片、头像、字号与留白；上方预览保留当前聊天首页结构，还能切换微信顶部。','切到「聊天详情」调顶栏、对话背景和底部输入框，支持独立上传背景图片；没有点击「应用」前都只是草稿。','在「图片素材」里分别给主页封面、聊天卡片底纸和对话背景选择图片。图片保存在本机素材库，JSON/CSS 不包含图片本身，换设备需要重新导入。','选「聊天气泡」，可以切换全部角色或单个角色，调颜色、圆角、尾巴和大小。','点「保存为方案」保存命名预设；需要交换样式时用「导出」或「导入 JSON / CSS」。想恢复旧版样式，点「停用当前定制」。'],test:'先改一项列表或详情颜色并应用，进入聊天验证生效；再停用确认原有样式恢复。单独切换角色验证气泡不会串号。',href:'../theme-studio/theme-studio.html',action:'打开主题工作台'},
    {id:'app-tutorial',category:'入门',title:'教程',summary:'从这里查功能入口、一步一步跟着真实页面操作，并保存测试记录。',location:'桌面 → 教程。',steps:['打开教程，先看「最近更新」了解当前版本增加了什么。','通过分类或搜索找到功能，点「一步一步跟着做」进入单步引导。','每一步可以打开真实页面，在新标签页完成操作后切回教程继续。','测试后勾选「我已经在手机上实际测试过这一项」，遇到问题写备注并导出测试记录。'],test:'启动任意一项分步教程，前进和后退，再勾选一条测试状态，刷新页面确认进度保留。',href:'../tutorial/tutorial.html',action:'打开教程'},
    {id:'app-inspect',category:'应用',title:'查手机',summary:'查看虚构角色的微信、朋友圈、浏览器、备忘录、钱包、音乐、地图、相册与设备剧情。支持角色许可、选择板块、单独刷新和剧情密码。',location:'桌面 → 查手机。',steps:['打开「查手机」后先选角色，进入该角色的虚构手机。','按照锁屏提示上滑或轻点，阅读角色的同意、犹豫或拒绝反馈；拒绝时不能强行进入。','勾选需要查看的板块，点「开始查看已选板块」，回到手机桌面后打开相应应用。','微信可以看具名联系人、撤回和已读未回，也可以以角色身份发送虚构消息；只有配置聊天 API 才会生成联系人回复。','在某个板块右上角点「刷新本板块」只更新该板块。未设置 API 时显示明确标记的本地剧情样例。','备忘录锁定区的剧情密码默认为111111，隐藏相册使用角色专属密码，能看到的内容随角色关系进度变化。','切换另一个角色检查聊天、秘密、相册与消费记录是否完全隔离；历史记录不会因自然跨天而直接清空。'],test:'选择两个角色分别打开，检查角色许可、5位以上联系人、10个板块、独立刷新、错误结果保留及跨角色记录隔离。此功能不读取真实通讯录、GPS 或支付记录。',href:'../inspect-phone/select.html',action:'打开查手机'},
    {id:'app-worldbook',category:'应用',title:'世界书',summary:'用于管理故事世界设定和可供角色引用的资料条目。',location:'桌面 → 世界书。',steps:['打开「世界书」，查看现有世界设定列表。','新增或编辑条目时，先写清条目标题、背景内容和触发线索，再保存。','返回角色聊天，用条目中明确的关键词验证上下文是否能引用该设定。'],test:'新增一条无敏感内容的测试设定，保存后重新进入世界书确认仍存在。',href:'../worldbook/worldbook/worldbook.html',action:'打开世界书'},
    {id:'app-memory',category:'应用',title:'记忆空间',summary:'查看和维护长期记忆；它与当前聊天窗口的最近消息条数不是同一设置。',location:'桌面 → 记忆。',steps:['打开「记忆空间」，确认当前所选角色。','查看当前角色已保存的记忆内容，再按页面提供的编辑入口维护记录。','切换到另一个角色，确认两者记忆不混用。'],test:'分别查看两个角色的记忆列表，确认当前角色切换后内容随角色变化。',href:'../worldbook/memory/memory.html',action:'打开记忆空间'},
    {id:'app-forum',category:'社交',title:'论坛',summary:'浏览帖子、话题和互动内容。',location:'桌面 → 论坛。',steps:['打开论坛首页，先认识顶部话题区和内容列表。','选择一条帖子进入详情，阅读正文和评论。','使用页面可见的发布或互动入口前，先确认当前账号/角色身份。'],test:'打开一条帖子详情再返回列表，确认详情正常显示且没有空白页。',href:'../forum/forum.html',action:'打开论坛'},
    {id:'app-wallet',category:'应用',title:'钱包',summary:'查看 MAOMAO 内的虚拟钱包和应用内模拟交易。',location:'桌面 → 钱包。',steps:['打开钱包，查看当前钱包页面显示的余额和交易信息。','在任何模拟交易前先阅读金额、用途和确认信息。','钱包是应用内模拟数据，不是真实银行账户，不会产生真实付款。'],test:'查看钱包首页及一条交易记录，不进行真实支付或输入银行卡信息。',href:'../wallet/wallet.html',action:'打开钱包'},
    {id:'app-music',category:'应用',title:'音乐',summary:'浏览音乐页面、推荐内容和最近播放。',location:'桌面 → 音乐。',steps:['打开音乐，查看推荐区域和「Recently played」等模块。','从页面可用的音乐条目进入播放或详情。','返回音乐页确认最近播放区域按页面实际数据更新。'],test:'打开音乐页并启动一个可用的示例条目，检查播放控件是否响应。',href:'../music/music.html',action:'打开音乐'},
    {id:'app-beauty',category:'外观',title:'聊天美化',summary:'单独管理聊天列表和聊天页面外观，不要把外观主题与角色数据设置混在一起。',location:'桌面 → 聊天美化。',steps:['打开「聊天美化」，查看「消息细节美化」和「聊天页面主题」入口。','一次只调整一个区域，预览后再保存。','返回聊天列表与聊天详情分别检查效果。'],test:'更换一项非破坏性的样式设置，确认列表和详情没有出现错位或文字遮挡。',href:'../beauty/beauty.html',action:'打开聊天美化'},
    {id:'app-theme-store',category:'外观',title:'主题商城',summary:'挑选并应用聊天列表主题、整套聊天主题、气泡预设和字体方案。',location:'桌面 → 主题商城。',steps:['打开主题商城，查看「聊天列表主题」「整套聊天主题」「聊天气泡预设」「字体方案」。','进入一个分类先预览，再选择需要的方案。','在「我的主题」里查看已保存或已应用的方案。'],test:'只切换一项主题方案，回到聊天列表和聊天详情检查；不满意就恢复原方案。',href:'../theme-store/theme-store.html',action:'打开主题商城'},
    {id:'app-characters',category:'角色',title:'角色库',summary:'创建和管理主角色，进入每个角色独立档案。',location:'桌面 → 角色库。',steps:['打开角色库，查看角色列表。','点开某个角色进入档案；可继续管理头像、基本资料、人设和说话习惯。','使用右上角添加入口创建新主角色，保存后回列表确认。'],test:'打开两位主角色档案，确认头像收藏和生活线数据各自独立。',href:'../worldbook/characters/characters.html',action:'打开角色库'},
    {id:'app-footprint',category:'角色',title:'角色足迹',summary:'按时间查看角色的行程和生活记录。',location:'桌面 → 角色足迹；也可从角色对话设置的 CHAT TOOLS → 足迹进入。',steps:['打开「角色足迹」，查看本周时间线和日期分组。','点开某条足迹记录，阅读当天行程和相关记忆。','切换角色或日期，查看对应记录是否更新。'],test:'打开一条足迹详情再返回时间线，确认页面导航和日期显示正常。',href:'../chat/footprint/footprint.html',action:'打开角色足迹'},
    {id:'app-settings',category:'设置',title:'设置',summary:'管理 API、图片生成、语音和手机外观等全局配置。',location:'桌面 → 设置。',steps:['打开设置，先查看 API 设置区域。','进入 API 设置，按服务商要求配置聊天模型；要生图还需单独配置图片模型。','回到设置，打开「角色生图与图库」可为某个角色保存外貌、生成图片和管理图库。'],test:'检查设置页和 API 设置能否打开；不要把 API Key 写入教程备注。',href:'../settings/settings.html',action:'打开设置'},
    {id:'app-admin-center',category:'管理',title:'管理中心',summary:'只有登录并获得超级管理员授权的账号可以管理 MAOMAO 的账号与邀请码。',location:'桌面 → 管理中心（管理员专用）。',steps:['先在当前隔离 QA 使用已有管理员账号登录；未经授权的账号不能进入管理中心。','从桌面打开「管理中心」，确认账号状态、授权列表和审计入口是否正常显示。','仅做只读验收，确认错误账号被引导至登录页；不要在正式版停用、重置、撤销或清空任何账户。'],test:'在隔离 QA 中验证管理员能打开管理中心、普通账号不能访问；不修改正式数据或执行破坏性管理操作。',href:'../admin/admin-center.html',action:'打开管理中心'},
    {id:'app-finance',category:'应用',title:'记账',summary:'记录和回顾 MAOMAO 内的收支条目。',location:'桌面 → 记账。',steps:['打开记账页，查看最近交易列表。','按页面可见的新增入口填写一笔测试记录，再检查金额和分类。','确认新记录显示在最近交易中后再离开。'],test:'新增一笔可辨认的测试记录，确认列表出现；随后按页面功能清理测试数据。',href:'../wallet/finance.html',action:'打开记账'},
    {id:'app-takeout',category:'应用',title:'外卖',summary:'浏览菜单并体验应用内模拟点餐和结算。',location:'桌面 → 外卖。',steps:['打开外卖页面，先浏览店铺和菜品分类。','选一份测试商品，查看购物车的数量和金额变化。','结算前确认这是 MAOMAO 内模拟订单，不会向真实商家下单。'],test:'仅将商品加入购物车并核对金额；不填写真实地址、电话或支付信息。',href:'../wallet/takeout.html',action:'打开外卖'},
    {id:'app-couple',category:'社交',title:'情侣空间',summary:'查看共同资料、愿望清单、动态和私密留言等区域。',location:'桌面 → 情侣空间。',steps:['打开情侣空间，依次认识 Profile、Bucket List、Moments、Whispers、Today。','在对应区域查看资料、愿望和记录；保存前确认对象和内容。','返回首页确认各区域仍显示对应内容。'],test:'只新增一条不含隐私的测试愿望或记录，确认显示后再决定是否保留。',href:'../couple/couple.html',action:'打开情侣空间'},
    {id:'app-growth',category:'应用',title:'共同成长',summary:'查看成长清单和一起解锁的项目。',location:'桌面 → 共同成长。',steps:['打开共同成长，查看「成长清单」和「一起解锁」。','选择一项适合的清单内容，按页面现有控件更新进度。','回到页面确认进度状态已更新。'],test:'完成一项可撤销的测试清单项，确认状态变化并记录结果。',href:'../growth/growth.html',action:'打开共同成长'},
    {id:'app-companion',category:'应用',title:'陪伴日历',summary:'查看日历、今天想聊的话题和重要日子。',location:'桌面 → 陪伴日历。',steps:['打开陪伴日历，查看今天日期和日历区域。','浏览「今天想聊什么」的提示。','进入「记住重要日子」区域，查看已保存的日期或按页面入口添加新日期。'],test:'查看一个已有日期提醒，确认日期和文字正常显示。',href:'../companion/companion.html',action:'打开陪伴日历'},
    {id:'app-games',category:'应用',title:'游戏大厅',summary:'查看可玩的互动游戏和调查类工具。',location:'桌面 → 游戏大厅。',steps:['打开游戏大厅，查看默契猜词、调查工具箱等卡片。','选择一个游戏进入，先阅读页面规则再开始。','结束后返回大厅，确认进度或结果按页面提示保存。'],test:'打开一个游戏并完成一次非破坏性练习，确认入口和返回流程正常。',href:'../games/games.html',action:'打开游戏大厅'},
    {id:'app-luckroom',category:'应用',title:'一点运气',summary:'和角色一起体验抽签、大转盘、78 张塔罗与今日运势。结果仅供娱乐参考。',location:'桌面 → 一点运气。',steps:['打开「一点运气」，可先选择一位角色，也可以选择独自游玩。','在「抽签」选择签筒并抽取；也能设置由你、角色或轮流抽签。','在「大转盘」中选择或编辑选项，点击旋转查看结果。','在「塔罗」中选择单张或过去／现在／未来三张牌阵，洗牌后点每张水晶牌翻开解读。','在「今日运势」查看娱乐化的今日卡片；通过历史记录检查不同角色的结果是否独立。'],test:'切换单张和三张塔罗，确认重新洗牌期间旧牌被隐藏、三张牌能分别翻开；切换角色后历史记录不串台。',href:'../luck-room/luck-room.html',action:'打开一点运气'},
    {id:'app-cafe',category:'应用',title:'咖啡馆',summary:'体验小店经营页面及经营事件。',location:'桌面 → 咖啡馆。',steps:['打开咖啡馆，查看「把一家小店，慢慢经营好」的首页内容。','按页面卡片进入经营项目或事件，先读清楚操作说明。','返回首页检查店铺状态或记录是否发生变化。'],test:'只进行一次低风险经营操作，检查页面响应及状态显示。',href:'../cafe/cafe.html',action:'打开咖啡馆'},
    {id:'app-live',category:'应用',title:'直播间',summary:'进入直播间页面查看当前可用直播内容与互动入口。',location:'桌面 → 直播间。',steps:['打开直播间，确认页面加载。','查看当前直播内容、角色信息和页面上实际出现的互动控件。','若没有直播内容，先确认角色资料和相关数据是否已准备，不要把空状态当成已开播。'],test:'打开直播间并返回桌面，确认页面不白屏；未显示直播时记录空状态提示。',href:'../companion/live.html',action:'打开直播间'},
    {id:'app-poster',category:'应用',title:'视觉档案',summary:'浏览保存的视觉海报与档案展示。',location:'桌面 → 视觉档案。',steps:['打开视觉档案，查看 VISUAL Archive 页面。','浏览已有视觉作品，选择一项打开详情。','返回列表检查作品卡片和图片是否正常载入。'],test:'打开一张已有视觉作品并返回，确认图片资源可正常显示。',href:'../poster/poster.html',action:'打开视觉档案'},
    {id:'app-library',category:'应用',title:'阅读',summary:'在书架中浏览和阅读书籍，并查看阅读设置。',location:'桌面 → 阅读。',steps:['打开阅读页，先查看「书架」中的书目。','点一本书进入阅读内容，按页面操作翻页或继续阅读。','需要调整阅读体验时打开页面内「设置」，完成后返回书架。'],test:'打开一本已有书并返回书架，确认书目和阅读位置仍正常。',href:'../library/library.html',action:'打开阅读'},
    {id:'app-envelope',category:'应用',title:'信封',summary:'为选定角色写下私人信件并查看往来信笺。',location:'桌面 → 信封。',steps:['打开信封，先在页面的「选择通信对象」处选择收信角色。','进入写信界面，填写信件内容和标题，再按页面保存或发送。','返回信封列表，检查信件是否归属于正确通信对象。'],test:'给测试角色写一封不含隐私的短测试信，确认收件角色正确。',href:'../envelope/envelope.html',action:'打开信封'},
    {id:'app-encounter',category:'应用',title:'邂逅',summary:'随机认识新人物，先收藏候选，再决定是否加入角色库；已有角色保持不变。',location:'桌面 → 邂逅；右上角「···」调整抽卡偏好。',steps:['打开邂逅，查看当前人物卡；向左滑动可跳过，向右滑动或点「收藏」可保留候选。','打开「候选收藏」查看已保存的人物；更换卡片不会把原角色库中的人设覆盖。','需要深入认识时从候选详情选择故事起点；只有主动确认创建后才将候选加入正式角色库。','返回「角色库」核对新角色与原有角色均正常；如果提示重名、保存失败或身份冲突，停止提交并记录报错。'],test:'在唯一 QA 使用测试候选完成一次收藏与重新打开，确认候选保留；正式创建角色要另外核对不会重复或覆盖已有角色。',href:'../encounter/encounter.html',action:'打开邂逅',issue:true},
    {id:'app-diary',category:'应用',title:'日记',summary:'按日期写入和回顾日记记录。',location:'桌面 → 日记。',steps:['打开日记，查看日历和已有记录。','选择日期后查看当日条目；使用页面内编辑入口新建或修改记录。','若页面提供「让角色读读这一页」，先检查选定角色，再决定是否发送给角色阅读。'],test:'新增一条无隐私的测试日记，切换日期后再返回确认记录保留。',href:'../diary/diary.html',action:'打开日记'},
    {id:'app-novel',category:'应用',title:'小说工坊',summary:'从作品书架进入作品设定、故事资料库、章节策划和读者来信。',location:'桌面 → 小说工坊。',steps:['打开小说工坊，查看「书架」和「所有作品」。','进入一部作品后，先补充「作品设定」和「故事资料库」。','按创作需要打开「章节策划台」或「读者来信」，不同工具负责不同环节。'],test:'创建一部测试作品并返回书架，确认作品卡片出现。',href:'../novel/novel.html',action:'打开小说工坊'},
    {id:'app-travel',category:'应用',title:'触梦旅行',summary:'浏览目的地档案、即将出发和已经抵达的旅程。',location:'桌面 → 触梦旅行。',steps:['打开触梦旅行，查看「旅程档案」首页。','在目的地档案中浏览地点和介绍，再选择想查看的目的地。','在「即将出发」与「已经抵达」区域查看旅程状态。'],test:'打开一个目的地详情再返回，确认卡片和介绍都能显示。',href:'../travel/dream-travel.html',action:'打开触梦旅行'},
    {id:'real-friends',category:'聊天',title:'真人好友与加密会话',summary:'通过好友码申请，双方同意并由管理员批准后可聊天。',location:'真人好友页。',steps:['在真人好友页生成好友码，只交给希望添加的人。','接受对方的好友申请并等待管理员批准。','打开好友的会话发送消息；需要时可移除、拉黑或举报。'],test:'在已开通真人好友的环境中确认好友关系后打开双方会话。',href:'../chat/contacts/real-friends.html',action:'打开真人好友'},
    {id:'app-date',category:'聊天',title:'线下模式',summary:'与选定角色进入线下剧情/赴约流程；它和线上聊天是不同场景。',location:'桌面 → 线下模式。',steps:['打开线下模式，先按页面提示选择一位角色。如果页面提示还没有可以约见的人，点「角色库」创建一位角色。','阅读当前场景内容，再使用页面里的剧情输入区域继续。','退出时使用页面内返回，回到桌面或角色入口。'],test:'只进入一个测试角色的场景并返回，确认角色选择和当前场景没有串号。',href:'../chat/date/date.html',action:'打开线下模式'},
    {id:'app-chat',category:'聊天',title:'聊天列表与角色会话',summary:'从聊天列表进入角色会话；底部「＋」工具与顶部「⋯」对话设置是两个不同入口。',location:'桌面 Dock → 聊天。',steps:['打开聊天列表，点一位角色进入单聊；群聊则从群聊入口进入。','底部输入栏左侧「＋」打开发送和互动工具菜单。','右上角「⋯」打开当前会话的对话设置。','切换角色时确认顶部名称和头像同步变化，再发送测试消息。','已开通的账号可从单聊「云端消息」填写允许上传的简介、设置时段，再开启角色问候。'],test:'在两个角色之间切换并分别发一条测试消息，确认消息和设置不串角色。',href:'../chat/chat/chat.html',action:'打开聊天'},
    {id:'app-shop',category:'应用',title:'店铺',summary:'浏览 MAOMAO 应用内商店商品和分类。',location:'桌面 Dock → 店铺。',steps:['打开店铺，查看「热销榜 · TOP 4」和「全部商品」。','选择商品查看名称、价格和详情。','如要模拟购买，先确认余额和订单信息；不要填写真实支付资料。'],test:'查看一个商品详情并返回列表，不进行真实支付。',href:'../wallet/shop.html',action:'打开店铺'}
  ]);

  var FAQS = [
    ['底部「＋」和右上角「⋯」有什么区别？','底部「＋」是发送/互动工具菜单；右上角「⋯」进入当前角色的对话设置。两个入口不同，不要把一个当成另一个。'],
    ['多气泡在哪里设置？','聊天详情右上角「⋯」→ 对话设置 →「回复气泡模式」，可选单条、自动、连续多条。'],
    ['聊天顶部绿色小圆点和「正在输入…」分别表示什么？','绿色小圆点表示单聊处于空闲线上状态；回复进行中顶部显示「正在输入…」，角色名称保持不变。底部星星继续按钮处理中会暂时禁用，完成后恢复。'],
    ['角色表情为什么不显示？','先在「全部表情」点击表情卡片下方的「收藏给TA」，再切到「角色表情」查看；点图片本身会直接发送表情。'],
    ['头像收藏和角色图片图库是同一个东西吗？','不是。头像收藏和配对头像在桌面「角色库」的角色档案；生成图片的角色图库在桌面「设置」→「角色生图与图库」。'],
    ['角色为什么没有主动发来系统通知？','对话设置里的「主动联系」当前说明为 MAOMAO 前台运行时检查。关闭网页后的云端主动消息和手机系统推送要单独验收，不能用这个开关代替。'],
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
    ['记忆', 'worldbook/memory/memory.html', '角色长期记忆'],
    ['论坛', 'forum/forum.html', '社区帖子与互动'],
    ['钱包', 'wallet/wallet.html', '钱包与虚拟交易'],
    ['音乐', 'music/music.html', '音乐播放器'],
    ['聊天美化', 'beauty/beauty.html', '聊天界面美化'],
    ['主题工作台', 'theme-studio/theme-studio.html', '手机聊天列表、详情及气泡样式编辑'],
    ['主题商城', 'theme-store/theme-store.html', '主题方案'],
    ['角色库', 'worldbook/characters/characters.html', '角色资料、头像收藏与配对'],
    ['角色足迹', 'chat/footprint/footprint.html', '角色相关足迹'],
    ['设置', 'settings/settings.html', 'API 与应用设置'],
    ['管理中心', 'admin/admin-center.html', '仅管理员使用的账号与授权管理'],
    ['教程', 'tutorial/tutorial.html', '逐步学习、练习与测试记录'],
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
    ['日记', 'diary/diary.html', '日记记录'],
    ['小说工坊', 'novel/novel.html', '小说创作'],
    ['触梦旅行', 'travel/dream-travel.html', '旅行探索'],
    ['线下模式', 'chat/date/date.html', '线下剧情与赴约'],
    ['聊天', 'chat/chat/chat.html', '聊天列表与角色会话'],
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
    var newest = published[0];
    $('updatesDate').textContent = newest
      ? ('VERSION ' + newest.version + ' / ' + newest.date)
      : 'PUBLIC RELEASE NOTES';
    if (!newest) {
      $('updateList').innerHTML =
        '<div class="release-empty">' +
          '<div class="release-status">NO PUBLIC RELEASE YET · 尚未发布</div>' +
          '<h3>正式更新公告将在发布后登载。</h3>' +
          '<p>这里仅记录正式版本的重要新功能、核心体验改进与安全稳定性更新。' +
          '开发测试、内部任务和零碎调整不作为版本公告发布。</p>' +
        '</div>';
      return;
    }
    $('updateList').innerHTML = published.map(function (release) {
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
      ? '<span class="status issue">待真机复测</span>'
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
