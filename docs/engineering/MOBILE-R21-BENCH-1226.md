# R21 移动性能复测 1226

本地旧版 a0adcdb47bd70ae20cebe92040a7969651f78bc9，候选 65fc5395a3981f6af9b4c3748b91705627142a5d，键盘修改 2bfafe789ff0b9334c0f4021acd5ff2509bf7d45。后者与初次本地构建的源码树相同。仅用 Linux Playwright 1.64.1 Chromium 156 和 WebKit 27.2，Pixel 7 和 iPhone 13 参数。禁用 SW，模拟账户，阻断外部请求。没有真机、真实 IME、刘海、生产 API、PWA 升级或线上验收。

各 SHA 独立工作树 npm ci 和 npm run build，在本分支根目录分别设置 DIST 指向产物，运行 node perf/mobile-r21.mjs，修复版另设 CHECK_KEYBOARD=1。礼物使用 node --test tests/chat-outgoing-append-perf.browser.test.mjs，旧版设 BASELINE=1。媒体用 node perf/mobile-media.mjs，WebKit 使用独立临时持久上下文，临时无痕上下文的原生 Blob 写入失败。旧 perf/bench.mjs 是另一条 Edge 旧页面路径。

## 观察值

每格为旧版 / 候选 / 键盘分支。5 次中位数 ms，从 input 或 click 到脚本观察状态再等一帧，含自动化开销。输入为 fill，发送为无 Key 落库并显示提示，随后点击关闭。设置为目录第 05 页进入和返回，含原动画。2 vCPU 上部分测试并行，噪声大，不能推断实际设备提速，也不能把事件分发耗时当作整帧耗时。

|引擎与历史|输入|SEND|切换上下文|
|---|---|---|---|
|Chromium 500|27/48/97|119/128/258|88/44/77|
|Chromium 3000|34/104/43|129/169/159|91/108/95|
|WebKit 500|221/344/197|657/849/473|646/336/337|
|WebKit 3000|281/170/362|682/760/900|645/673/280|

设置进入和退出 Chromium 1082/1123/1090 和 969/951/951，WebKit 2779/2199/3101 和 2299/2097/2466。两引擎候选的设置目录图标读取 0，打开两次各查 31 项元数据，已移除的仪表定时器启动 0 次。

360、375、390、393、412、430、600、768 px 首屏 500 条，聚焦输入框后 VisualViewport 高度压低 300 px，连续 60 次 resize/scroll。候选两引擎逐宽重复写入 60 次键盘属性，修复后均 1 次。同步事件分发中位数 Chromium 76.05 → 0.1 ms，WebKit 192.5 → 低于 1 ms 分辨率。输入框底边分别 494.5、492.5 px，低于 544 px 可视下界，底部变量 26 px，收起后属性移除。整帧的布局与绘制仍有开销。修复仅调整 R21/R34 共享键盘监听调度，未实测 R34，回滚只需还原 shared/js/chat-v21-bridge.js。

## 资源审计

- 500 条消息含末尾 50 张独立 32×32 PNG。真实 IndexedDB 读取和 DOM 均为首屏 28，上滑一次共 46。读取并发峰值 28，再读 46 张全部命中。测的是 toDataUrl 调用重叠，未测浏览器内部解码线程或堆字节。chat-v21-chat-runtime.js 的 chatMediaReads 成功后无淘汰，老消息 DOM 随上滑累积，完整历史仍会解析。后续应在聊天运行时独立验证有界并发和缓存回收，保留正在使用的视图以及账户隔离。未改并行施工中的媒体运行时。
- chat-v21-p0.js 普通聊天图片最长边 960、JPEG 0.82，先读整文件，解码失败回退原数据。普通图片入口未见原文件大小预检。群头像入口 12 MiB、720、JPEG 0.86，文件 5 MiB。贴纸 8 MiB，小 GIF 保留。forum-media.js 最多 4 张，单张 8 MiB、合计 24 MiB，最多 4 个并发读取。以上是代码核查，未实测极大文件。
- media-repository.js 按 assetId 取元数据和 Blob，含 hash、owner、角色及时间索引。引用维护还存在 getAll。image/audio 类型分别限 8/20 MiB，不覆盖通用 chat-media 类型。Live Photo 视频校验容器和 12 MiB 限制。角色点歌按 ID 读音频，隐藏或离页停止并释放对象 URL。未转码用户原件。
- chat-notifier.js 可用事件时省略未读轮询，主动消息和跟进定时器仍会唤醒，隐藏时提前返回。sw.js 激活时仅按既有规则淘汰旧应用壳。未增加缓存删除、数据迁移、存储键或接口变更。
