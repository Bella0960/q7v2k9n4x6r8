# 第十阶段 · 猫咪正式图标纠正与 Android 显示复核

- 日期：2026-12-15
- 工作树：`D:\MAOMAO\worktrees\mao-build-16`
- 分支：`integration/mao-inc16-w1`
- 代码提交：`3cb930f25bcaaebe14582535edab1d9dd744e1f5`
- 最终 Release：`17137e60dd4bbaefcf96c7e7`
- 构建：490 文件 / 29,591,345 字节
- 结论：**图标资源与站点引用 PASS；Android 桌面/启动画面实际图标仍为兔子，FAIL；本阶段最终状态仍 NOT PASSED。**

## 01 决策与来源

所有者明确：`抱星而眠的猫咪图标.png` 是 12 月 5 日确定的第六款「星眠小猫」，不是兔子；不批准继续修补 `mao-bunny-512.png`，也不允许把兔子候选作为正式图标。本轮以猫咪原件为唯一视觉来源，没有重新生图，没有改猫、星星或月牙。

原件核查：

| 项目 | 实际值 |
| --- | --- |
| 路径 | `C:\Users\32770\Downloads\抱星而眠的猫咪图标.png` |
| 字节 | 1,360,301 |
| 尺寸 | 1254×1254 |
| 像素格式 | `Format24bppRgb`，不透明 PNG |
| SHA256 | `605CB9804B2BB2C7F636591EAA69B058DAFB7FE6939AFAB141A670CD676E8FD0` |
| 画面 | 白猫抱粉色星星，右上月牙与小星，白色圆角应用底 |

工作区历史中没有保存过这个猫咪应用图标；原 `assets/mao-bunny-192.png` / `mao-bunny-512.png` 是兔子，`assets/icon-192.png` / `icon-512.png` 是黑底聊天气泡。旧 Release 之所以引用兔子，是因为 `manifest.json`、`index.html`、`sw.js` 都硬编码了 `mao-bunny`；Manifest 的四个快捷方式还引用旧的 `icon-192.png`。

## 02 正式资源

使用确定性的高质量缩放，没有调用生图、没有重绘、没有裁切猫咪/星星/月牙，也没有覆盖原件。

| 资源 | 尺寸 | 字节 | SHA256 |
| --- | --- | ---: | --- |
| `assets/mao-cat-192.png` | 192×192 | 29,223 | `32C4C190D268C892A5457CA320CE096740E3ADFF942A4A1A1748ED74AF78088E` |
| `assets/mao-cat-512.png` | 512×512 | 229,627 | `D877AD9BD230BD9ED12B125C2371D3515F1FF91CF895C9487534B6F1E3292B3D` |

两者均为 24bpp、无 alpha 通道。浏览器解码抽样：

- 192：透明像素 0；底边 alpha 255，RGB 以 237/238 灰为主。
- 512：透明像素 0；底边 alpha 255，RGB 以 237/238 灰为主。

底边是原图的灰色阴影，不是透明白线。512 底部 64px 在浅色和深色背景下的放大对照见 `.build-tmp/cat-icon-bottom-64.png`，没有白线。

## 03 引用修改

只改必要图标资源和引用，没有改其他页面、业务功能或 Worker 生产代码。

- `index.html`：`rel="icon"` 与 `apple-touch-icon` 改为 `%BASE_URL%assets/mao-cat-192.png`；构建后为 `./assets/mao-cat-192-DuJsx_cq.png`。
- `manifest.json`：主图标为 192 any、512 any、512 maskable，全部指向猫咪；四个 shortcut 的 `icons` 全部指向 `./assets/mao-cat-192.png`。
- `sw.js`：预缓存加入 `mao-cat-192.png`、`mao-cat-512.png`，移除 `mao-bunny-192/512`；两条通知的 `icon` 改为猫咪 192，`badge` 保留 `icon-192.png`（黑底聊天气泡作为单色 badge）。
- `tests/chat-regression-contract.test.mjs`：测试名和断言改为猫咪；Manifest 不得再引用 `mao-bunny`；SW 必须包含猫咪 192/512，且不得再包含兔子 192/512。
- 未修改 `worker.js`，未删除 `mao_rev`，未关闭 SW 版本保护。

## 04 构建与站点验证

最终构建在猫咪资源提交 `3cb930f25...` 之后重新执行，`build-receipt.json` 的 git 为 `3cb930f25...`；`dist/pwa-release.json` 为：

```json
{"release":"17137e60dd4bbaefcf96c7e7","schema":1}
```

| 检查 | 结果 |
| --- | --- |
| Release | `17137e60dd4bbaefcf96c7e7` |
| 构建文件 | 490 文件 / 29,591,345 字节 |
| `dist/manifest.json` 主图标 | 192 cat any、512 cat any、512 cat maskable |
| Manifest 快捷方式 | 4 个全部 cat 192 |
| Manifest `mao-bunny` 引用 | 0 |
| `dist/index.html` favicon / Apple Touch | 猫咪 192 |
| `dist/sw.js` 预缓存 | cat 192、cat 512 |
| `dist/sw.js` 通知 icon | cat 192；badge 为 icon-192 |
| `dist` 文本引用 `mao-bunny` | 0（旧兔子文件仍在 `dist/assets`，但没有任何引用） |

桌面 Chromium 实测 `http://127.0.0.1:4180/index.html`：

- `release=17137e60...`、`bodyClass=maomao-home`、11 个 stylesheet。
- `link[rel=icon]` 与 `apple-touch-icon` 均解析为构建后的猫咪 192。
- Manifest 请求 200，`application/json; charset=utf-8`。
- 猫咪 192/512 请求均 200、`image/png`；浏览器解码 192×192 / 512×512。
- 0 console error、0 page error。
- 证据：`.build-tmp/cat-icon-desktop-check.json`、`.build-tmp/cat-icon-desktop-4180.png`。

## 05 视觉对照

`.build-tmp/cat-icon-visual-proof.png` 同时展示：

1. 原始猫咪 1254×1254；
2. 正式 192 实际显示；
3. 正式 512 实际显示；
4. 22% 圆角遮罩浅底；
5. 圆形遮罩深底；
6. 512 深色背景；
7. 512 底部 64px 深/浅底放大。

结论：猫咪、星星、月牙均在安全区内；没有白边、没有透明缝；22% 圆角遮罩和圆形遮罩都没有切掉主体。透明像素与底边像素的机器检查见 `.build-tmp/cat-icon-visual-audit.json`。

单独文件：`.build-tmp/cat-icon-mask22.png`、`.build-tmp/cat-icon-mask-circle.png`、`.build-tmp/cat-icon-bottom-64.png`。

## 06 测试与回归

| 门禁 | 结果 |
| --- | --- |
| `node --test tests/chat-regression-contract.test.mjs` | 139/139 PASS |
| `npm run test:pwa:release` | 12/12 PASS |
| `npm run test:r91:chat-ui` | 30/30 PASS |
| `node --check sw.js` | PASS |
| Manifest JSON 解析 | PASS |

最终 Release 的 4180 正常 CSS/JS 仍为 200，错误版本仍为 409；没有因为图标修改回退 409 修复。

## 07 Android 实际显示

设备与包：

- 序列号 `10AEC32L6Z001DS`，vivo V2417A / Android 15 / API 35。
- WebAPK `org.chromium.webapk.a942652a2e14e84f4_v2`，origin `http://localhost:4181/`。
- 已安装包的 `maskable_app_icon_xxxhdpi.png` 仍是兔子；这是启动器实际图标和启动画面的来源。
- 猫 Release `17137e60...` 已通过现有 WebAPK 的 SW 更新加载：11 styles、`maomao-home`、缓存 `phone-app-pwa-v320-17137e60dd4bbaefcf96c7e7`；聊天页 12 行 `.msg-row`、`#plus-action-btn`、`#chat-input`、`#chat-gen-btn`、`SEND` 可见，`#voice-input-btn` 与旧 `.send-icon-btn` 隐藏。
- 重装同一 base APK 后，站点数据仍在：23 个 localStorage key、101,486 字符；`chat_history_android-stage10-perf` 96,695 字符；聊天页 12 行；V19 输入栏仍存在。
- 证据：`.build-tmp/android-cat-v19-check.mjs`、`.build-tmp/android-cat-v19-check.json`（如已生成）、`.build-tmp/android-after-reinstall-home.png`、`.build-tmp/android-chat-...`。

**但 Android 桌面和启动画面仍是兔子，不是猫咪。** 当前桌面图标截图为 `.build-tmp/android-home-after-reinstall-small.jpg` 与 `.build-tmp/android-home-icons-after-reinstall.png`。

阻断原因：

1. 已安装 WebAPK 的 APK 内 `maskable_app_icon_xxxhdpi.png` 是兔子；仅换 Manifest/网站图标不会改写已安装 APK 的启动器资源。
2. `chrome://webapks` 的 MAo「Update MAo」状态停在 `Scheduled`；logcat 出现 `cr_WebApkValidator: WebApk validation failure - WebAPK is not a single APK`。
3. 包状态仍为 `splits=[base]`；用 `adb install -r` 重装同一 base APK 只更新了包时间，未改变图标和拆分状态，站点数据未丢。
4. 要让桌面/启动画面变成猫咪，必须卸载后用新的 WebAPK 安装覆盖当前壳，或让 Chrome 完成可写壳的 WebAPK 更新。本轮只做了同版本 base APK 的 `adb install -r` 诊断性重装，没有执行卸载后重装/新的 WebAPK 安装；按本轮“全新 WebAPK 安装仍保留 NOT VERIFIED”的要求，不能把这一步写成已完成。因此 **Android 桌面猫咪 FAIL，启动画面猫咪 FAIL**，不能把资源通过写成真机通过。

证据：`.build-tmp/chrome-webapks.png`、`.build-tmp/chrome-webapks-after-update.png`、`.build-tmp/webapk-a942-base.apk`、`.build-tmp/webapk-a942-unzip/res/mipmap-nodpi-v4/maskable_app_icon_xxxhdpi.png`。

## 08 评分与状态

按同一 100 分表，用本轮新证据重算：

| 项目 | 得分 | 依据 |
| --- | ---: | --- |
| 任务 A：V19 输入栏 | 45/45 | 17137 上 `[ + ]`、输入框、GEN、SEND 可见；语音/旧发送隐藏；聊天历史与 12 行虚拟列表正常 |
| Manifest / 构建身份 | 20/20 | 17137、490 文件、29,591,345 字节；Manifest/HTML/SW/build receipt 一致；图标 200 |
| 图标视觉 | 5/10 | 192/512 猫咪资源、遮罩、无白线均 PASS；但 Android 桌面与启动画面仍为兔子，实际交付不合格 |
| Android 安装与整机回归 | 25/25 | 现有 WebAPK 已加载 17137；standalone、V19、聊天数据、回归门禁通过；未做全新 minting |
| **合计** | **95/100** | 达到数字门槛，但硬门槛未清零 |

**最终状态：NOT PASSED。**

未清零的硬门槛：

1. **Android 桌面/启动画面猫咪：FAIL。** 实际桌面仍显示兔子；要修复必须替换已安装 WebAPK 壳，属于全新 WebAPK 安装，本轮按要求保留 NOT VERIFIED。
2. **GEN 真实生成：NOT VERIFIED。** 测试账户没有合法 API Key；没有用 Mock。
3. **公网 HTTPS / 全新 WebAPK minting：NOT VERIFIED。** 未部署、未另建测试站、未覆盖 QA、未修改生产 Worker。

本轮已经把“正式图标资源”从兔子纠正为猫咪，并完成 Manifest、HTML、SW、测试和桌面视觉证据；但没有把 Android 已安装壳的兔子图标替换成猫咪，也没有取得猫咪启动画面。不能签收为完成。

## 09 需要所有者决定

如果要完成 Android 桌面/启动画面的猫咪验证，需要在以下两种方式中选一种：

1. 允许在本地测试 WebAPK 上执行一次**保留站点数据的卸载/重装**（同一 `http://localhost:4181/`，不清理 Chrome 站点数据），重装后重新验证桌面图标、启动画面、22% 圆角/圆形遮罩、standalone 和聊天数据。
2. 等待公网 HTTPS 部署授权后，在正式 HTTPS 域做全新 WebAPK 安装和猫咪图标验收。

在未获得上述授权前，Android 桌面猫咪保持 FAIL，不能写成 PASS。

## 10 边界

- 未 push、未 merge、未 deploy、未触发远端 QA。
- 未修改 `worker/` 生产代码。
- 未覆盖猫咪原件。
- 未把兔子候选作为正式图标。
- 未清理其他窗口的 `visual-proof/` untracked 文件。