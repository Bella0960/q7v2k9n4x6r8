# 交付取证与 Android 离线准备

本目录为独立操作工具。不会上传、发布、安装、改写工作树或调用 QA。使用 Python 3.11+、Git、Gradle 8.9、完整 JDK 17 或兼容版本和 Android SDK 35。将 build-tools/35.0.0 加入 PATH。首次 Gradle 构建会下载官方依赖。操作前确认源码和构建工具可信。使用所有者控制的加密磁盘，私有目录放在仓库及任何网站、同步盘、CI 缓存之外，权限 0700。不要上传归档或密钥。

## 归档

在仓库根目录设置 TOOL 为 tools/commercial-delivery/delivery.py。WEB 指向最终实际交付树，VAULT 是私有输出目录，SOURCES 是单独整理、已脱敏的证据目录。不要把用户数据库、对话、访问令牌、环境文件或签名目录作为输入。

```sh
umask 077
python3 "$TOOL" inventory "$WEB"
python3 "$TOOL" snapshot "$WEB" "$VAULT" --sources "$SOURCES"
python3 "$TOOL" verify "$WEB" "$VAULT" "$SAVED_DIGEST"
```

snapshot 输出清单摘要。将此值另存到所有者控制的只读存储中，连同原交付树做独立备份。verify 使用另存的摘要验证证据及原交付树。工具不复制完整网站，也不提供可信时间戳。目录权限不能代替加密。

- 不传 sources 时所有资源待核。传入时会复制该目录全部材料。rights.json 的键为相对于 WEB 的交付路径，值含 sha256 和 kind。original 条目必须用 draft、history、approval 引用原稿、修改记录和确认记录。thirdParty 条目用 license 引用许可文件。引用路径均相对于 SOURCES。字体、图标、库及混合产物应人工核实，第三方或混合产物不能整体登记为原创。哈希匹配只表明字节一致。
- 将含 sourceCommit 的正式发布原始回执原样保存为 SOURCES/release-receipt.json。仅在已核实实际发布时间、提交、版本及最终交付树后，额外传入 --publication 指向私有 JSON，字段为原始回执的 receiptSha256、sourceCommit、release、含时区的 publishedAt、inventory 给出的 deliverySha256。工具核对字段一致性，不认证签发人。只含提交的 QA 回执、本地重建或构建时间都不能证明实际交付内容与时间，缺材料时保持候选状态。
- 归档历史本地资源型签名 APK 时追加 --apk、--pin 和 --channel。工具比较 APK 内实际网页和 WEB 全量逐文件摘要。如果原构建有压缩或版本改写，使用改写后的交付树。不可为通过比对而伪造回执。

## 分离构建与签名

当前 Android 壳直接加载服务器页面，包内不复制网站。shell 记录原生提交、时间、包名和来源，签名后输出独立私有 JSON 与 APK。旧 unsigned 命令传入的网页仅作为对照材料。实际网站发布请另行归档，不将打包时的网页当成用户访问的版本。仅用可信的原生提交构建和签名。测试包与调试包只使用唯一 QA，商业包仅用正式网站。直接 Gradle 构建无私有构建回执，不能用作正式签名输入。

从 appassets 本地来源切换为联网来源不会自动迁移浏览器存储。升级预检拒绝旧来源，请保留旧安装，先核准导出和恢复，未完成数据核对不得覆盖。联网版同来源保留 WebView 存储，实际升级需在真机复核。

```sh
python3 "$TOOL" shell "$VAULT" 4 1.0.3 --channel test
python3 "$TOOL" sign "$VAULT" --apk "$UNSIGNED" --expected "$APPROVED_SHA256" --channel test --keystore "$STORE" --alias "$ALIAS" --pin "$APPROVED_CERT_SHA256"
python3 "$TOOL" upgrade --previous "$PREVIOUS" --apk "$SIGNED" --channel test --pin "$APPROVED_CERT_SHA256"
```

测试包使用独立应用 ID、可见测试标记及独立测试证书。commercial 保留原应用 ID。版本号示例不能替代已发版本台账。商业签名仅在所有者隔离环境执行，使用独立保管的密钥、从受信渠道核对的未签名包摘要和证书 SHA-256（64 位十六进制）。密码只在交互终端输入，禁止通过聊天、命令行参数、构建脚本或日志传递。签名前核验交付清单与包名，签名后重新归档。禁止混用两套密钥。

upgrade 只核对签名、渠道、包名、来源回执和版本递增。真实验收需在专用测试机安装旧测试包，写入合成的设置、头像和本地草稿，再用 adb install -r 覆盖同包同证书新版本，不卸载、不清数据。冷启动逐项比对，核对登录、停用回收、授权恢复和 WebView 存储来源，另测刘海屏、状态栏、全屏返回、输入法、文件选择和麦克风授权。历史 debug 包如与商业包签名不同，不可直接覆盖或承诺数据迁移。

工具不赋予分发资格。账号授权、停用、异常监控、域名与权限审查、正式签名、升级保数据、真机验证及所有者批准均完成前不得外发。运行独立测试用 python3 -B -m unittest discover -s tools/commercial-delivery。

### Cross-origin restore rehearsal
Run `LEGACY_WEB=/absolute/path/to/verified/assets/www CONNECTED_WEB=/absolute/path/to/candidate node tools/commercial-delivery/continuity.browser.mjs` with Playwright Chromium. Only generated data is used. The harness intercepts traffic locally, stubs account identity and accepts the full restore prompt in a fresh disposable profile. It tests export, import, cold restart, A/B/A separation and unchanged source. It cannot certify Android download support, OS package replacement or server revocation. Keep the original app and a verified backup until on-device checks pass. Never replace an appassets installation with a hosted-origin shell in place.
