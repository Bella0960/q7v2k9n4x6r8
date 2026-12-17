# Diary 第二阶段数据接入记录（进行中）

日期：2026-12-17  
分支：`codex/mao-diary-memory-phase1-1217`

## 已接入的正式契约

新增独立桥接文件：`diary/js/diary-v19-data-bridge.js?v=phase2-1`。

它在 V19 原稿应用脚本启动前完成映射，不替换 V19 视觉，也不创建新的正式日记键。

| 能力 | 实际通道 |
| --- | --- |
| 正式文字存储 | `localStorage.maomao_diary_entries_v1` |
| V19 运行时键 | `localStorage.mao-diary-v19-preview-v1`，仅作为原稿渲染模型和去掉照片 dataURL 的展示缓存 |
| 照片存储 | IndexedDB `maomao_diary_photo_store_v1` / object store `photos` |
| 照片键 | `<entryId>::<0..7>`，与旧 Diary 实现一致 |
| 标签 | 旧版数组 `tags` ↔ V19 逗号文本 |
| 类型 | 旧版 `noteType` ↔ V19 `kind`，同时写回两个字段 |
| 备注 | V19 `remark`，额外兼容读取 `personalNote` |
| 角色留言 | `charComments` 原样保留；保存时合并旧留言，避免 V19 模型覆盖 |
| 收藏 / 置顶 | `favorite`、`pinned` |
| 日期 / 时间 | 旧版 ISO `date`、`createdAt`、`updatedAt` ↔ V19 `day`、展示用 `date/time` |

V19 原稿内置 `sample-*` 演示记录不会迁移到正式存储。若正式键不存在但浏览器中存在第一阶段 V19 本地记录，只迁移用户新建的 `local-*` 或非 `sample-*` 记录。

## 已验证

新增测试：

- `tests/diary-v19-data-bridge.test.mjs`：映射、标签、留言、演示数据隔离、照片分组。
- `tests/diary-v19-phase2-data.browser.mjs`：真实浏览器新建、照片写入 IndexedDB、刷新恢复、收藏、删除及照片清理、独立浏览器上下文存储隔离。
- `tests/diary-v19-phase1.browser.mjs`：八视口视觉与交互回归；测试夹具改为写入正式日记键，避免继续依赖原稿演示数据。
- `tests/diary-storage-trust.test.mjs`：旧正式存储写入、收藏/置顶回滚、角色留言和旧照片迁移契约。
- `npm run build`：通过，`postbuild` 资源隔离测试通过。

## 尚未完成，不能宣布 Diary 第二阶段全部完成

1. V19 隐藏角色留言面板仍需接入真实 `PhoneStorage.getCharacters()` 与 `PhoneAPI.complete()`；当前已保证旧 `charComments` 不被覆盖，但还没有在 V19 面板内生成/删除留言。
2. 旧版备份 JSON（`app: MAOMAO Journal`, `version: 2`，标签为数组、照片由 IndexedDB 或备份内嵌）到 V19 导入器的兼容转换还未完成；V19 自身导出/导入闭环可工作，但不能等同于旧备份恢复验收。
3. 日记备份导出仍需按旧版完整备份格式（含照片）核对。
4. 角色自动写日记、自动偷看留言等旧能力尚未桥接到 V19。
5. Android 真机软键盘、安全区、厂商 WebView 和 PWA 离线升级仍未做真机验收。

## 缓存

`sw.js` 升级为 `phone-app-pwa-v208`，显式预缓存 Diary 数据桥和 phase2 版本化适配资源。旧 `diary/diary.html` 仍保留为兼容实现和旧存储测试入口，但不是桌面/PWA 用户入口。
