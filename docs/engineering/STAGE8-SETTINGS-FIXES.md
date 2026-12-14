# 第八阶段 · 设置功能补齐与发布包整改

- 施工基线：`7cc7a95f78805b7dd52a889664b0cedd2878a698`（`integration/mao-inc16-w1`）
- 施工方式：先按“实际入口 → 控件事件 → 权威契约 → 实际消费者”复核，再只修真实未接线或退化项；不重做第七阶段已通过项。
- 构建身份：`release=b499a973104c7cc887011bb5`；`dist` 486 文件；`sw.js` 的 `BUILD_RELEASE`、`CACHE_NAME`、`pwa-release.json`、HTML `mao-build-release` 四处一致。

## 01 · 08 外部工具与 MCP

### 已修复

- V9 08 改为以 `maomao_mcp_connections_v1` 为真实来源，`external_tools_services` 只作页面镜像。
- 同步时保留真实 `id`、`name`、`updatedAt`；不再因 `http://localhost` 丢行；不再整体重写所有时间戳。
- 独立连接管理页删除的服务，会在 V9 下次 hydrate 时从镜像移除，不再“复活”。
- V9 服务行展开时调用真实 `MaoMcpClient.initialize()` + `listTools()`，状态写入 `已连接 · N 工具 / 连接失败 / 需在连接管理页授权`。
- 08 服务页新增真实入口 `[ OPEN CONNECTION MANAGER ]`，指向既有 `/settings/mcp-connections.html`；实际 `tools/call` 复用该页，没有另造调用器。
- 认证下拉改为禁用提示：令牌只在连接管理页的页面会话内输入，不写入本地配置，避免把无认证探活误标成已授权。

### 实测证据

- 本地 MCP stub：`http://localhost:4319/mcp`，协议 `2025-03-26`，工具 `echo`。
- 独立页：`initialize` 成功，`tools/list` 返回 `echo`，`tools/call` 返回 `echo:hello`。
- V9 08：seed 两条连接（HTTPS + localhost），任意点击后 `id/updatedAt` 原样保留；删除 HTTPS 行后 store 只剩 localhost；展开 localhost 行显示 `已连接 · 1 工具`。
- 页面无 JS 异常；`settings.html` 13 页模板对比仅 08 `body` 变化，其余 12 页 CSS/body/scripts 未变。

### 判定与边界

- 判定 **B**：本机真实 MCP 连接、发现、调用已走通；生产 MCP、OAuth/Bearer 服务端、角色级工具授权仍未验证。
- `PERMISSIONS` / `PLUGINS` 两个 tab 仍是签收样机目录，不伪造可用开关；本轮未接角色权限编辑。

## 02 · 09 全局对话设置与未绑定开关

### 全局

- 记忆条数同时写入活动方案 `api_profiles_v1[active].memoryCount` 与镜像 `api_settings.memoryCount`；读取优先活动方案，缺失才回退镜像。
- 记忆滑杆补 `pointerup / keydown / keyup / blur` 触发，解决“只改预览、不发 click/change”的缺口。
- 语言、流式输出、震动、长按、TTS 继续写既有真实键：`chat_reply_language`、`chat_stream_enabled`、`maomao_haptics_enabled_v1`、`chat_longpress_mode`、`minimax_tts_config`。
- 实测：滑杆 20 → 25 后，`chat_experience_settings.memory=25`、`api_settings.memoryCount=25`、`api_profiles_v1[0].memoryCount=25` 三处一致。

### 角色级

- 09 主面板 `#rolePage` 的角色下拉改为真实 `ai_custom_characters`；语言/音效/震动/长按/TTS/Voice ID/主动联系均按 `chat_*_<roleId>` 回填与保存。
- 签收页自身还保留一份预览草稿 `chat_experience_settings:role`，其点击处理会调用 `renderRolePage()` 把其它控件重置成草稿默认值。桥在 `#rolePage` 捕获阶段接管 `data-role-inherit / data-role-own / data-role-segment` 点击，并在子页打开时重新 hydrate 真实值，避免“点一个开关把其它开关冲掉”。
- 继承 ON 删除角色键，继承 OFF 写显式值；主动联系写 `chat_proactive_contact_<id>` 的 `'true'/'false'`，已注册设备再调 `setCharacterAutonomy`。
- document 层孤立子页 `#sub-role-chat-preferences` 的三个签收 pill 也已接同一组真实键，保存按钮不再弹“预览已保存”假 toast。
- 实测：ROLE_A 主动联系 false → true 保存后键为 `'true'`，ROLE_B 保持 `false`；ROLE_A 语言从 `ja` 切继承后键被删除；ROLE_B 音效 `ding` 不受影响。
- 双向往返：ROLE_B 继承 ON → OFF、语言 `ja`、收消息音效 `ding`、主动联系 ON，保存后键为 `ja/ding/true`；重开子页回填继承 OFF、`ja`、`ding`、ON。反向继承 ON 保存后键删除，重开回填继承 ON。

### 判定与边界

- 判定 **A（本地偏好）**：真实键写入、刷新回填、角色隔离均已验证；**B（云端主动联系）**：真实云端投递未验证。
- 孤立子页当前没有导航入口；09 主面板的 `#rolePage` 是可用且完整的入口。未为了加入口改动签收导航。

## 03 · 04 全局主动联系总闸

- `hydrate04` 不再用“当前活动角色的 per-role 值”覆盖全局 `cloud_devices.contact`；缺失时按旧用户兼容默认 `true`，显式 `false` 保持不变。
- `sync04` 只把全局值作为“尚未单独设置角色”的默认值，已有角色偏好不被覆盖。
- 设备已注册且云端值与本地不同时，调用既有 `MaomaoCloud.setGlobalAutonomy()`；失败提示 `GLOBAL AUTONOMY NOT UPDATED`。
- `chat-notifier.js` 新增 `proactiveGlobalEnabled()` 总闸：`cloud_devices.contact === false` 时 `chooseProactiveCandidate` 与 `checkProactiveContacts` 直接返回；键缺失时保持旧行为。
- 实测：无 `cloud_devices` 且 ROLE_A=false、ROLE_B=true 时，04 显示 ON，store 写 `contact:true`；显式 seed `contact:false` 时显示 OFF 且不被角色值重置；通知器对 false/true/缺失分别返回 false/true/true。

### 判定与边界

- 判定 **B**：本地门控和通知器总闸真实验证；真实云端 `setGlobalAutonomy` 与跨设备投递 NOT VERIFIED。

## 04 · 10 通话视频背景与重置

- 真实键：`call_default_type`、`call_video_bg`、`call_ringtone`、`call_dnd`、`call_ai_initiate`。
- 视频背景 `plain / gradient / blur` 由 `hydrate10/sync10` 双向映射，`chat/call/call.html` 读取 `call_video_bg` 应用 `.video-bg`。
- 重置仅重置上述 5 项，带 `resetOverlay/confirmReset` 二次确认；不清聊天记录、角色或其他设置。
- 实测：seed `blur` 显示“虚化氛围”，点 gradient 后真实键变 `gradient`；确认重置后 5 键恢复默认 `voice/plain/true/false/false`，`chat_history_ROLE_A` 与 `ai_custom_characters` 完全不变；通话页读取背景正常。

### 判定与边界

- 判定 **B**：本地浏览器实测通过；真机通话与真实音频链路 NOT VERIFIED。

## 05 · 发布包精简与构建身份

- `vite.config.js` 的 `excludedHtmlDirs` 与 `excludedDirs` 均加入 `visual-proof`、`docs`、`perf`、`previews`；不删除 D 盘原始证据，只从正式构建排除。
- 清空 `dist` 重建：**486 文件**（上一轮 639，净减少 153；含原 143 个 `visual-proof` 文件）。
- `dist/visual-proof`、`dist/docs`、`dist/perf`、`dist/previews` 均为 0；`pwa-pages.json` 不含这些非产品页面。
- 构建身份四处一致：
  - `pwa-release.json` = `b499a973104c7cc887011bb5`
  - `sw.js` `BUILD_RELEASE` = `b499a973104c7cc887011bb5`
  - `sw.js` `CACHE_NAME` = `phone-app-pwa-v320-b499a973104c7cc887011bb5`
  - `settings/settings.html` `mao-build-release` = `b499a973104c7cc887011bb5`
- `npm run preview:contract`：页面 200；正确 `mao_rev` 返回 `X-Mao-Release` + `immutable`；错误 `mao_rev` 返回 409。

## 06 · 测试

- `node --test tests/settings-v9-consumer-contract.test.mjs tests/chat-prefs-consumer-contract.test.mjs`：5/5。
- `node --test tests/chat-regression-contract.test.mjs`：139/139。
- `node --test tests/pwa-release-stamp.test.mjs tests/pwa-navigation-cache.test.mjs tests/sw-navigation-cache-lifecycle.test.mjs tests/pwa-cross-version-upgrade.test.mjs`：39/39。
- `npm run build`：成功，postbuild 3/3。

## 07 · 剩余阻断

- 真实生产 MCP、OAuth/Bearer 服务端、角色级工具授权：NOT VERIFIED。
- 真实云端主动联系、跨设备推送、真实账号：NOT VERIFIED。
- 真机 Android / Windows 的通话、背景渲染、音频链路：NOT VERIFIED。
- 08 `PERMISSIONS` / `PLUGINS` 仍为签收目录，不伪造启用开关。
- 09 孤立子页无导航入口；主面板 `#rolePage` 为可用入口，是否合并/删除子页等待所有者裁定。
- 字体颜色、状态栏安全区、群记忆新版、小说工坊四页、深色定稿：等待设计原件，不猜稿。
- 邮箱改绑、上下文共享：等待所有者批准，未改 `worker/`。