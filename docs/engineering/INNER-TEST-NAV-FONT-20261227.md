# 12/27 内测：字体跨页与桌面返回

所有者内测反馈；施工基线 `8b570700985723611fda40a9871846e3db13b956`（总控请求 `d5bd3653404a7a444a940d6885e3c2c918a8679d`）。独立候选，不改变原稿、账号权限、SW 命名空间或付费服务，不发布。

- 实际构建的 WPE WebKit 基线：保存字号 24 后进入正式 R21，CSS 全局倍率为空（期望 1.714），因为 font-only 页完全跳过字号。现在所有字体运行时读取相同字号，font-only 不改变根几何；默认聊天正文、查手机备忘录/列表/对话正文消费字号，主题自定义重要规则优先。固定 px 的其他应用仍需逐页复核。
- 原 font-display:swap 与异步 IDB 导致先闪默认字体。已选本地字体时最多 350ms 初始样式等待，地址就绪即放行，font-face 用 block，坏记录恢复页面可见。未选字体不等待。缓存账号验证和 IDB 回退不变。无 SW 控制且已预热时不重复写完整缓存；首次预热及 SW 缓存失败修复不变。超慢网络/大字体回退、物理手机速度待验。
- 查手机 nested native-surface 明确选择上传字体时继承；原稿默认不变。
- 保留 05 定稿的 12–24：全局读取、独立字体设置、作品字体导入/导出、备份验证统一 12–24 整数。旧值不覆写、越界 25 拒绝；作品应用通知只同步字号，不请求网络字体。
- 桌面 2/3 页返回已由 Cat 修复，不重复开发。音乐搜索回车由独立音乐文件责任人处理。

## 实测

- 原基线完整构建通过；新增真实字体测试基线 WPE 失败于真实 R21 24pt 倍率为空。
- 修补后完整 Vite 构建通过；`node --test tests/font-runtime-performance.test.mjs tests/theme-package-font.test.mjs tests/theme-package.test.mjs` 34/34。
- `tests/font-global-navigation.browser.mjs` Chromium 158、WPE WebKit 均通过实际字体上传、R21、钱包、桌面、查手机备忘录、24pt 与缺失字体恢复。首个已加载字体可见帧本地 145.2ms (Chromium)、816ms (WPE)，采样未见可见默认字体家族帧。物理手机/弱网未测。
- `tests/desktop-return-page.browser.mjs` 原基线 WPE、修改后 Chromium 通过设置/角色/阅读/Dock聊天真实返回、历史、底部返回、账号隔离、桌面手势、坏页码保护。
- `tests/theme-package-font-backup.browser.mjs` Chromium 与 WPE 通过含 24pt 的作品字体真实字节、主题及全量备份 SHA、引用、ArrayBuffer 往返、坏包拒绝、旧 URL 和音频边界。
- 多设备物理 Chrome/Via/Safari、全站网络导航耗时与实际私有会话保障仍待测；不得靠跳过服务器验证缩短耗时。

未执行正式 QA；协调者需对合并后精确 SHA 跑完整门禁及线上回执。
