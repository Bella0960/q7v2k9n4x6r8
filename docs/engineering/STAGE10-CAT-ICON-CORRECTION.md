# 第十阶段 · 猫咪正式图标纠正（2026-12-15 最终候选）

- 工作树：`D:\MAOMAO\worktrees\mao-build-16`
- 分支：`fix/mao-cat-official-icons-20261215`
- 代码提交：`472542e8c29a549dc289f833da23c8c7b5c56cb0`
- 构建回执 git：`472542e8c29a549dc289f833da23c8c7b5c56cb0`
- 候选 Release：`28c8aa5f689facf5b0405efd`
- 构建时间：`2026-12-15T15:44:20.664Z`
- 图标专项结论：**192 / 512 / maskable 资源、Manifest、HTML、SW 与浏览器渲染 PASS；Android 桌面快捷方式和启动画面 BLOCKED；线上 QA 仍是旧兔子 Release，未部署。整体不签收。**

## 01 来源与核查

所有者确认：`C:\Users\32770\Downloads\抱星而眠的猫咪图标.png` 是 12 月 5 日确定的第六款「星眠小猫」，不是兔子。本轮没有重新生图、没有改猫咪造型、没有另选概念板，也没有覆盖原件。

| 项目 | 实际值 |
| --- | --- |
| 原件路径 | `C:\Users\32770\Downloads\抱星而眠的猫咪图标.png` |
| 尺寸 | 1254×1254 |
| 字节 | 1,360,301 |
| 像素格式 | `Format24bppRgb`，不透明 PNG |
| SHA256 | `605CB9804B2BB2C7F636591EAA69B058DAFB7FE6939AFAB141A670CD676E8FD0` |
| 画面 | 白猫抱粉色星星，右上月牙与小星，白色圆角应用底 |

当前仓库的 `assets/mao-cat-192.png`、`assets/mao-cat-512.png` 曾经是猫咪，来源提交为 `3cb930f25bcaaebe14582535edab1d9dd744e1f5`；但旧做法直接把 1254 原图整体缩小，圆角卡片在画面中只占约 81%，四周白边大，512 的视觉重心偏小，所有者仍未批准。

线上 QA 仍引用兔子，真实原因不是本地源码：

- `https://preview.mao520.com/manifest.json` 当前主图标仍是 `./assets/mao-bunny-192.png`、`./assets/mao-bunny-512.png`，maskable 也是 `./assets/mao-bunny-512.png`；四个 shortcut 仍指向 `./assets/icon-192.png`。
- `https://preview.mao520.com/qa-build-receipt.json` 返回 `{"sourceCommit":"8fb20953235d8cf71c881554f2a7677ed8f721df"}`。
- 线上 `index.html` 的 `mao-build-release` 为 `e907b2a98ff812b86aedbfd1`，git 为 `8fb20953235d8cf71c881554f2a7677ed8f721df`，构建时间 `2026-12-11T11:12:18.128Z`。

也就是说，线上 QA 还是 12 月 11 日的旧版本，本地 `28c8aa5f...` 没有部署到 QA；因此浏览器/桌面看到的仍是旧 Release 的兔子。本轮遵守“不擅自部署、不覆盖 QA”，没有改动线上环境。

## 02 正式资源

以猫咪原件为唯一视觉来源，使用确定性高质量缩放；没有生图、没有重绘、没有裁切猫咪/星星/月牙。

| 资源 | 裁切 | 尺寸 | 字节 | SHA256 |
| --- | --- | --- | ---: | --- |
| `assets/mao-cat-192.png` | 1120×1120，起点 `(67,95)` | 192×192 | 33,411 | `7A7978A677C78185C1B626328B39F41BBAC331C9AD3D6679BD7207469557A6ED` |
| `assets/mao-cat-512.png` | 1120×1120，起点 `(67,95)` | 512×512 | 250,100 | `4D477A650E7C0066121BE4BA4FB10D99103974D5638781C2A7B8FBACEB535B70` |
| `assets/mao-cat-maskable-512.png` | 1057×1057，起点 `(99,127)` | 512×512 | 260,078 | `580D686EC0DF2F1824F996EC167E87D8A35C0F2717A4EF676D76569259276F92` |

三份资源均为 `Format24bppRgb`，alpha 255–255，透明像素 0。普通 512 底边像素以 237/238 灰为主，不是白色，也不是透明白线；底部 64px 在深/浅背景下均没有白线。maskable 版本四周留约 1.8% 白边，供 Android 遮罩裁切，猫、星星、月牙均在安全区内。

## 03 引用修改

本轮只改必要图标资源和引用，没有改其他页面、业务功能或生产 Worker。

- `manifest.json`
  - 192 any → `./assets/mao-cat-192.png`
  - 512 any → `./assets/mao-cat-512.png`
  - 512 maskable → `./assets/mao-cat-maskable-512.png`
  - 四个 shortcut 的 icon → `./assets/mao-cat-192.png`
- `index.html`：`rel="icon"` 与 `apple-touch-icon` 仍引用 192 猫咪；构建后为 `./assets/mao-cat-192-CFkDFhru.png`，该文件与 `mao-cat-192.png` 的 SHA256 完全一致。
- `sw.js`：预缓存加入 `./assets/mao-cat-maskable-512.png`，保留 `mao-cat-192.png`、`mao-cat-512.png`。
- `tests/chat-regression-contract.test.mjs`：断言 192 any、512 any、512 maskable 分别指向三个猫咪文件；SW 必须包含 maskable；Manifest/HTML/SW 不得引用 `mao-bunny`。
- 未修改 `worker.js`，未关闭 SW 版本保护，未删除用户数据。

## 04 构建与站点验证

最终构建在提交 `472542e8c...` 之后执行，`dist/build-receipt.json` 为：

```json
{"release":"28c8aa5f689facf5b0405efd","git":"472542e8c29a549dc289f833da23c8c7b5c56cb0","gitShort":"472542e","built":"2026-12-15T15:44:20.664Z","schema":1}
```

| 检查 | 结果 |
| --- | --- |
| Release | `28c8aa5f689facf5b0405efd` |
| 构建回执 git | `472542e8c29a549dc289f833da23c8c7b5c56cb0` |
| `dist/manifest.json` 主图标 | 192 cat any、512 cat any、512 cat maskable |
| Manifest 快捷方式 | 4 个全部 cat 192 |
| Manifest `mao-bunny` 引用 | 0 |
| `dist/index.html` favicon / Apple Touch | 192 猫咪，hash 与正式 192 一致 |
| `dist/sw.js` 预缓存 | cat 192、cat 512、cat maskable |
| `dist/sw.js` / `index.html` / Manifest 的 `mao-bunny` 文本引用 | 0 |
| 所有正式图标 HTTP | 200，`image/png` |
| 正式图标实际尺寸 | 192×192 / 512×512 / 512×512 |

浏览器像素对照（把正式资源与原件对应裁切区缩放到同尺寸后逐像素比较）：

- 192：平均绝对差 `1.408`，最大 `34`。
- 512：平均绝对差 `0.479`，最大 `35`。
- maskable 512：平均绝对差 `0.478`，最大 `35`。

差异来自浏览器与编码器的缩放采样，不是另一张图；可以确认三份正式资源都来自猫咪原件，而不是兔子。

`dist` 采用 `emptyOutDir: false` 的追加式输出，目录内仍保留旧哈希文件和未引用的旧兔子文件；正式 Manifest/HTML/SW 引用为 0 个兔子。这是构建目录清理策略的历史问题，本轮没有为了图标去改动 `vite.config.js` 或删除其他窗口的产物。

## 05 视觉证据

- `.build-tmp/icon-rebuild/visual-proof-v2.png`：原件、192、512、22% 圆角遮罩、maskable 圆形遮罩、深色背景、底部 64px 对照。
- `.build-tmp/icon-rebuild/audit-v2.json`：尺寸、alpha、透明像素、四角、底边像素和像素差。
- `.build-tmp/icon-rebuild/tablet-icon-proof.png`：平板真实浏览器显示 192、512。
- `.build-tmp/icon-rebuild/tablet-icon-proof-lower.png`：平板真实浏览器显示 maskable 圆形遮罩和深色背景。
- `.build-tmp/icon-rebuild/tablet-tabbar-crop.png`：平板地址栏 favicon 放大，显示猫咪。

结论：192/512 是猫咪；猫、星星、月牙完整；圆角遮罩和圆形遮罩没有切掉主体；没有透明边缘；底部没有白线。

## 06 测试与回归

| 门禁 | 结果 |
| --- | --- |
| `node --test tests/chat-regression-contract.test.mjs` | 139/139 PASS |
| `npm run test:pwa:release` | 12/12 PASS |
| `npm run test:icons:presets` | 5/5 PASS |
| `node --check sw.js` | PASS |
| Manifest JSON 解析 | PASS |
| 正式图标 HTTP 200 / MIME `image/png` | PASS |

## 07 平板真实设备

设备与浏览器：

- Xiaomi MI PAD 4（`clover`），Android 8.1.0 / SDK 27，序列号 `4c68e8d`。
- 物理 1200×1920，density 320，DPR 2，原生 CSS 视口 600×960。
- `com.android.browser` 10.4.8，页面内核 Chrome 61.0.3163.128。
- 无 Chrome、无 Play Store、无 Firefox、无 MAOMAO WebAPK 包。

本轮用临时 `adb reverse tcp:4183 tcp:4183` 让平板访问本地候选；该端口只用于静态预览，不是 HTTP 代理，测试后已清理。平板真实浏览器成功加载 `28c8aa5f...`，地址栏 favicon 为猫咪，图标核对页显示 192/512/maskable 均为猫咪。

**Android 桌面图标：BLOCKED，未通过。** MIUI Browser 菜单没有“添加到桌面”，桌面长按“添加工具”只有快捷开关，没有网页快捷方式；MIUI 桌面虽然注册了 `com.android.launcher.action.INSTALL_SHORTCUT`，但 `am broadcast` 无法从 shell 安全构造 `Intent.EXTRA_SHORTCUT_INTENT` / `EXTRA_SHORTCUT_ICON` 这两个 Parcelable 参数。没有为了取证擅自安装第三方浏览器、WebAPK 壳或辅助 APK。

**启动画面：BLOCKED。** 平板没有 Chrome/Play Store，MIUI Browser 不是 WebAPK 宿主，无法在本机完成全新 WebAPK 安装和启动画面取证。不能把浏览器里的图标核对页冒充 Android 启动画面。

**线上 QA：NOT VERIFIED / 未部署。** 线上仍是 `e907b2...` 的兔子 Manifest；所有者明确禁止擅自部署、合并或覆盖 QA，本轮没有部署。

## 08 状态与评分

| 项目 | 状态 | 依据 |
| --- | --- | --- |
| 192 图标是猫咪 | PASS | 资源、像素差、浏览器和平板实机显示 |
| 512 图标是猫咪 | PASS | 资源、像素差、浏览器和平板实机显示 |
| maskable 512 | PASS | 独立全幅资源、圆形遮罩实机显示 |
| Manifest 正式引用 | PASS | 192/512/maskable/4 shortcuts 全部猫，兔子引用 0 |
| HTML favicon / Apple Touch | PASS | 构建后 hash 与正式 192 一致 |
| SW 预缓存 | PASS | 192/512/maskable 全部包含 |
| 浏览器遮挡/圆角 | PASS | 视觉证据和真机截图 |
| Android 桌面显示猫咪 | BLOCKED | 平板无 WebAPK 宿主，MIUI 浏览器无桌面快捷方式入口 |
| 启动画面猫咪 | BLOCKED | 无 Chrome/Play Store，无法全新 WebAPK 安装 |
| 线上 Release 切换 | NOT VERIFIED | 未获部署授权，线上仍是旧兔子 Release |

图标专项内部评分：**9/10**。扣分项只有 Android 桌面/启动画面未取证；不能因为资源通过就写成整机通过。

**整体状态：NOT PASSED。** 图标候选已经完整提交到独立分支 `fix/mao-cat-official-icons-20261215`，但没有部署、没有合并、没有覆盖 QA；Android 桌面猫咪和启动画面仍未真实闭环。

## 09 边界

- 未合并 `main`，未部署生产，未修改生产 Worker，未覆盖 QA。
- 未覆盖猫咪原件，未继续修补兔子，未把兔子作为正式图标。
- 未重新生图，未改猫咪造型，未另选概念板。
- 未删除用户图片、聊天记录、账号数据、字体或媒体。
- 未清理其他窗口的 `visual-proof/` 未跟踪文件。
- 临时 4183 端口转发和本地预览服务在测试后清理。