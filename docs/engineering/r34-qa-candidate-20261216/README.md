# R34 QA 候选发布材料（仅准备，未提交、未部署）

日期：2026-12-16  
仓库：`Bella0960/q7v2k9n4x6r8`  
候选分支：`integration/mao-cumulative-20261216`  
候选运行时代码提交：`e8212c04728aa291b4289836eaca413c25320cc6`  
代码基线：`54c3cd23467750ca24d13b990ea25166b62787f8`  
固定 QA 站：`https://preview.mao520.com/`（本包未触发任何 QA / 生产发布）

## 本候选范围

仅修改 `chat/v21/home.html`（+3 行，局部样式）：

- `#p-home .conversation` 改为顶部对齐，`#p-home .conversation .data` 增加 17.5px 顶部内边距；
- 使角色名称/时间行垂直中心与头像照片中心对齐；头像尺寸、圆角、位置与色彩不变；
- 会话行高由 76px 调整为 92.1px，列表仍可正常滚动，最后一条不被底部音乐条遮挡；
- 不涉及消息存储、账号隔离、索引、网络请求、数据结构或用户数据。

## 验证结果

- `npm run build`：通过（含 postbuild 3/3），构建回执标识候选提交 `e8212c04728aa291b4289836eaca413c25320cc6`。
- 桌面 Chromium 六档视口审计（360/375/390/393/412/430px，合成数据，`align-audit-result.json`）：
  - 六档全部 `ok:true`；
  - `alignDelta = 0px`（上一轮为 17.8px：nameCenter 271.2 / avatarCenter 289.0 → 两边均为 288.0）；
  - 页面宽度等于视口宽度，`scrollWidth == innerWidth`，无列表/导航横向溢出；
  - 最后一条会话与音乐条保持 `clear:true`；
  - `pageErrors=0`、`consoleErrors=0`。
- 改前基线 `54c3cd23` 上已有的功能验证仍作为回归依据：`verify-r34-round.cjs` 23/23、`audit-r34-mobile.cjs` 六视口 `ok:true`、`audit-r34-perf.cjs` 内存采样 `ok:true`；本次仅追加 CSS，不改变业务脚本。
- MI PAD 4 真机（`4c68e8d` / `MI_PAD_4` / `clover`）：通过既有 `adb reverse tcp:4410 tcp:4410` 实际打开 `http://127.0.0.1:4410/chat/v21/home.html` 并截图确认 R34 页面加载；这是 ADB 反向访问，不是局域网/公网访问，且截图对应修复前基线 `54c3cd23`，修复后真机复测 **NOT VERIFIED**。

## 未验证 / 阻断

- 局域网直连被 Windows 防火墙阻断：WLAN 为 `Public`，`New-NetFirewallRule` 仅限 `LocalSubnet` 的 4410 入站规则返回“拒绝访问”。4410 服务已监听 `0.0.0.0`，电脑本机访问 `http://192.168.0.103:4410/chat/v21/home.html` 为 200；手机同网直连仍 **NOT VERIFIED**，未修改防火墙、网络类别或系统代理。
- Android 手机 6 尺寸真机、MI PAD 4 软键盘遮挡/横竖屏/安全区/触摸手势、PWA 真机缓存切换与真机性能仍 **NOT VERIFIED**。
- 既有业务缺口保持不变（转发/多选批量/失败重试、红包/转账正式交易链路、媒体持久化、完整单聊/群聊设置与群治理、添加朋友/好友申请、角色资料完整编辑、独立应用双向同步）；本轮未重写聊天引擎，也未重复开发已有页面。

## 固定 QA 请求文件

`qa-release-request.json` 已按固定入口字段准备，但**尚未提交到 QA 仓库，也未执行 release**。只有在负责人明确授权 QA-only 发布后，才可按 `RELEASE_POLICY.md` 通过唯一固定 QA 入口提交；禁止部署生产、修改 Worker、合并 main 或暴露开发服务到公网。

## 回滚

仅回退 `e8212c04728aa291b4289836eaca413c25320cc6` 即可恢复上一版布局；不涉及数据迁移或用户数据清理。
