# 13 页设置签收模板逐页比对（2026-12-16）

比对对象：`D:\MAOMAO\handoff\settings-r3-incoming\extracted\pages` 与累计分支 `settings/settings.html` 中运行时 `PAGES` JSON。

严格字节比较的边界：独立签收 HTML 含 `<head>`、样式、脚本和首尾缩进；内嵌版本按 Shadow DOM 拆成 `body/css/scripts`，并接入真实存储与业务桥。因此“原始整文件字节”不具备直接可比性。下表同时列出 body 去首尾空白、压缩空白、CSS/JS 与抽取文件结果。

抽取后的逐文件内容保存在 `evidence/settings/extracted/<页码>/`，机器结果为 `evidence/settings/settings-byte-compare.json`。

| 页 | 签收原件 SHA-256 | body 严格 | body 去首尾 | body 压缩空白 | CSS 严格/压缩 | JS 严格/压缩 | 实际说明 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 01 | `b1710c6d93632e46…` | 否 | 是 | 是 | 否 / 否 | 是 / 是 | body 去首尾空白后一致；JS 严格一致；CSS 因 Shadow DOM 承载方式与原件不同。 |
| 02 | `f5e6175641cd26f5…` | 否 | 是 | 是 | 否 / 否 | 是 / 是 | body 去首尾空白后一致；JS 严格一致；CSS 因 Shadow DOM 承载方式与原件不同。 |
| 03 | `98d1a098d10bfb29…` | 否 | 是 | 是 | 否 / 否 | 否 / 否 | body 去首尾空白后一致；JS 从预览键接入真实 `voice_settings` 等业务键；CSS 为内嵌作用域版本。 |
| 04 | `e7bc80dca20fcd34…` | 否 | 是 | 是 | 否 / 否 | 否 / 否 | body 去首尾空白后一致；JS 接入 `cloud_devices`；CSS 为内嵌作用域版本。 |
| 05 | `5a69f816d75ff230…` | 否 | 是 | 是 | 否 / 否 | 否 / 否 | body 去首尾空白后一致；JS 接入 `appearance_settings` 并含主题桥接；CSS 为内嵌作用域版本。 |
| 06 | `2cf1661b600fa0e9…` | 否 | 是 | 是 | 否 / 否 | 否 / 否 | body 去首尾空白后一致；JS 接入 `regex_rules`；CSS 为内嵌作用域版本。 |
| 07 | `538ca0d7c9fcca41…` | 否 | 是 | 是 | 否 / 否 | 否 / 否 | body 去首尾空白后一致；JS 接入伴侣协议存储键；CSS 为内嵌作用域版本。 |
| 08 | `fe587c77a4eba9a8…` | 否 | 否 | 否 | 否 / 否 | 否 / 否 | body 不能按空白归一化一致：首个可见差异为 `LOCAL PREVIEW` 变为 `LOCAL CONTROL`，并可能伴随结构/桥接差异；JS 接入 `external_tools_services`。需以 extracted diff 复核，不能宣称与签收原件一致。 |
| 09 | `a47f3c740708b9e9…` | 否 | 是 | 是 | 否 / 否 | 否 / 否 | body 去首尾空白后一致；JS 接入 `chat_experience_settings`；本分支还包含 #657 对二级页定位/返回的有意修复，视觉/CSS 差异需结合该提交查看。 |
| 10 | `99dd89db70dc3681…` | 否 | 是 | 是 | 否 / 否 | 否 / 否 | body 去首尾空白后一致；JS 接入 `call_settings`；CSS 为内嵌作用域版本。 |
| 11 | `fe741397fbecf59a…` | 否 | 是 | 是 | 否 / 否 | 否 / 否 | body 去首尾空白后一致；JS 接入 `sticker_libraries`；CSS 为内嵌作用域版本。 |
| 12 | `2acbb1101c73604b…` | 否 | 是 | 是 | 否 / 否 | 否 / 否 | body 去首尾空白后一致；JS 除存储键外追加正式备份/恢复引擎桥接；CSS 为内嵌作用域版本。 |
| 13 | `7126f6deaec47829…` | 否 | 是 | 是 | 否 / 否 | 是 / 是 | body 去首尾空白后一致；JS 严格一致；CSS 因 Shadow DOM 承载方式与原件不同。 |

## 结论

- 没有任何一页能按“独立 HTML 整文件字节完全相同”报告通过；这是内嵌拆分、Shadow DOM 样式承载和业务存储桥接共同导致的。
- 12 页 body 在去除首尾空白后与签收原件一致；08 页存在实际模板文案/结构差异，不能标记为视觉字节一致。
- 01、02、13 的内嵌脚本与原件脚本一致；其余多数页面把预览存储键替换为正式业务键，12 页另接备份引擎，09 页包含已合入的二级页修复。
- 本轮按要求未新增云推送按钮、未修改签收视觉、未修改测试断言。
