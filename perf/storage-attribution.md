# 聊天入口存储耗时归因

基线 db4d529fb7c1f547205af68c81e380633bf7c3d8。仅交付审计，保留现有业务行为。不存在优化前后两个版本。

## 结果

同一份 Vite 构建依次跑 A1 B1 B2 A2。A 仅测交互，B 增加 getItem 和 JSON.parse 探针。每组每内核 4 次进入和 4 次返回。各列为独立中位数，单位 ms。占比先对每次计算 (getMs + parseMs) / readyMs 再取中位数。A/B 之间的差异含环境抖动和计时扰动，不能解释为提速。

|内核与动作|A 总交互|B 总交互|B 历史读取次数 / 解析次数|B 历史读取 ms|B 历史解析 ms|B 历史合计占比|
|---|---:|---:|---:|---:|---:|---:|
|Chromium 进入|2497|2426.5|2 / 1|0|9.75|0.36%|
|Chromium 返回|986.5|989.5|80 / 80|1.1|29.55|3.26%|
|WebKit 进入|1747|1675.5|2 / 1|0|6.5|0.39%|
|WebKit 返回|533.5|553|80 / 80|0|21.5|4.33%|

- shared/js/mao-account-scope.js 的 scopedStorage 在就绪后给逻辑键附加身份前缀，再调用原生 getItem。shared/js/chat-v21-bridge.js 的 buildConversations 对每个未隐藏会话调用 lastHistoryMessage，readJSON 读取该角色整段历史，反向找有效预览。80 次是不同角色的读取，简单按键去重没有命中机会。pin 和未读各有自己的键，本表未计入。
- shared/js/chat-v21-p0.js 的 settingStorageKey 和 readJSON 对缺失值直接回退。默认数据到 readyMs 时两端设置读取中位数 17 / 18 次，均无命中、无解析，读取中位耗时均为 0 ms。到可见性核验时为 19–20 / 19–21 次。上轮 20–22 次的采样点更晚，包含额外三帧。没有改变读取逻辑。
- extra 单独写入短 remark，两个角色各测一次。Chromium / WebKit 就绪前设置读取、命中、解析次数中位数各为 17 / 18.5。读取 0.5 / 0 ms，解析 0.05 / 0.5 ms，交互 2960.5 / 1891.5 ms，占比 0.020% / 0.032%。不能外推到大型自定义配置。
- B 进入时到首次检测就绪前的最大帧间隔中位数 695 / 936 ms，远高于历史解析。间隔包含脚本加载和帧调度，不能直接定位到某个长任务。没有依据为这些键引入跨渲染摘要或改变身份校验。

## 方法与边界

Linux Playwright Chromium 156.0.8078.4（Pixel 7，CPU 4× 减速）和 WebKit WPE 27.2（iPhone 13，无减速），390×844。每轮新上下文，通过本地 worker 和模拟账号走生产页面，拦截外站和真实 API，禁用 SW。80 个角色，r0、r1 各 3000 条文本，其余各 80 条。列表点击 r0、返回、点击 r1、返回。核对列表 80 行、当前角色、3000 条上下文、可见第 2999 项及正文、页面无未捕获错误。

readyMs 从 pointerdown 到新文档检测到聊天上下文完整或列表 r0 存在后的下一帧。visibleCheckMs 包括驱动等待目标可见及检查就绪。atReady 冻结就绪时的计数，cost 为较晚采样。B 只在原生读取匹配合成角色的历史和设置键时计时，将下一个 getItem 前首次 JSON.parse 参数与返回字符串相等的调用归入该键。无法捕捉延迟解析，不代表所有 JSON 工作。0 表示低于时钟分辨率或没有调用。读取计时不包含外层账号代理。单独 replay 通过页面正式 localStorage.getItem 做热读，80 键一组重复 10 次，21 次设置一组重复 200 次，不解析，不与交互时间相加。

包含账号代理的热读每组均值（Chromium / WebKit）为历史 1.49 / 0.20 ms、空设置 0.189 / 0.060 ms。补入设置后分别为历史 0.42 / 0.20 ms、设置 0.0215 / 0.060 ms。单轮热读仅作量级参考。

未测物理设备、冷磁盘、真实媒体或超大配置。未改写持久化或引入缓存，未跑跨账号切换、撤回、导入等失效矩阵和无关全套 QA。

## 复现

在上述基线构建 dist，安装项目 Playwright 双内核，在本草稿执行。每行输出 JSON，原始记录见同名 JSON 文件。

```sh
export DIST=/absolute/path/to/db4d/dist
unset TRACE SETTINGS REPLAY
node perf/storage-attribution.mjs
TRACE=1 node perf/storage-attribution.mjs
TRACE=1 node perf/storage-attribution.mjs
node perf/storage-attribution.mjs
SETTINGS=1 TRACE=1 node perf/storage-attribution.mjs
REPLAY=1 node perf/storage-attribution.mjs
SETTINGS=1 REPLAY=1 node perf/storage-attribution.mjs
```
