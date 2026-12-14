# 第七阶段 · 角色「可联系时段」未签收 UI 审阅包

> 归属说明：这块 UI **不是签收设计**。它由施工方在第六阶段为接入已存在后端而新增，
> 单独列出代码、截图与交互说明，交所有者与 GPT 审阅；未批准前不作为视觉定稿，也不扩展其他界面。

## 01 位置与触发

- 文件：`settings/js/v9-real-bridge.js`（纯新增，未改 V9 签收 HTML/CSS）
- 触发：打开 09 屏 →「角色聊天偏好」子页，在子页正文末尾注入一个默认收起的 `<details id="roleScheduleBlock">`
- 收起状态只占一行（`可联系时段 · CONTACT WINDOW`），不改变原页面首屏长度
- 样式只复用子页已有变量（`--line / --muted / --ink / --serif / --mono`），没有新增字体、图片或动画

## 02 代码范围

```
git diff --stat 731e1d84b..HEAD -- settings/js/v9-real-bridge.js
→ 151 insertions(+), 0 deletions
```

本轮只改 1 行：保存按钮原来的 `var(--accent, var(--wine,#886060))` 兜底会在子页缺变量时渲染酒红色，
已改为 `var(--ink,#111)`，保持纯灰阶。除此之外没有触碰签收页。

## 03 截图

| 文件 | 内容 |
| --- | --- |
| `visual-proof/_v9-proof/role-schedule-collapsed.png` | 390×844，默认收起 |
| `visual-proof/_v9-proof/role-schedule-expanded.png` | 390×844，展开并回填 r1 |
| `visual-proof/_v9-proof/role-schedule-block.png` | 折叠块局部 |
| `visual-proof/_v9-proof/role-schedule-page-375.png` | 375×812，整页上下文 |

度量（390 视口）：块宽 338，高 396（展开）；标题 10px 等宽、+1.4 字距；输入 13px 衬线；
375 视口下 x=26、right=349，无横向溢出；430 视口居中于 400 宽内容区。

## 04 HTML 结构（展开态，节选）

```html
<details id="roleScheduleBlock">
  <summary>可联系时段 · CONTACT WINDOW</summary>
  <div class="rs-grid">
    <label><span>角色</span><select id="rsRole">…真实角色…</select></label>
    <label><span>时区（IANA）</span><input id="rsTimeZone" placeholder="Asia/Shanghai"></label>
    <label><span>允许开始</span><input id="rsActiveStart" inputmode="numeric" placeholder="08:00"></label>
    <label><span>允许结束</span><input id="rsActiveEnd" inputmode="numeric" placeholder="23:00"></label>
    <label><span>忙碌开始（可选）</span><input id="rsBusyStart" placeholder="HH:MM"></label>
    <label><span>忙碌结束（可选）</span><input id="rsBusyEnd" placeholder="HH:MM"></label>
    <label><span>休息开始（可选）</span><input id="rsAsleepStart" placeholder="HH:MM"></label>
    <label><span>休息结束（可选）</span><input id="rsAsleepEnd" placeholder="HH:MM"></label>
  </div>
  <label class="rs-check"><input id="rsAway" type="checkbox"><span>当前设为外出</span></label>
  <div class="rs-actions">
    <button id="rsSave" class="rs-save" type="button">保存到云端</button>
    <span id="rsState" class="rs-state">已保存的作息</span>
  </div>
  <p class="rs-note">允许时段为必填；忙碌与休息可留空。跨午夜可写 22:00 → 06:00。未保存有效作息的角色不会进入云端调度。</p>
</details>
```

完整 DOM 与运行期取值：`visual-proof/_v9-proof/role-schedule-ui.json`

## 05 CSS（全文）

```css
#roleScheduleBlock{margin-top:20px;border-top:1px solid var(--line,rgba(0,0,0,.12));padding-top:14px}
#roleScheduleBlock>summary{list-style:none;cursor:pointer;font:10px var(--mono,"Courier New",monospace);letter-spacing:1.4px;color:var(--muted,#888);padding:4px 0}
#roleScheduleBlock>summary::-webkit-details-marker{display:none}
#roleScheduleBlock .rs-note{font:11px var(--serif,serif);line-height:1.7;color:var(--muted,#888);margin:10px 0 0}
#roleScheduleBlock .rs-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px 12px;margin-top:12px}
#roleScheduleBlock label{display:flex;flex-direction:column;gap:5px;min-width:0}
#roleScheduleBlock label>span{font:9px var(--mono,"Courier New",monospace);letter-spacing:1px;color:var(--muted,#888)}
#roleScheduleBlock input[type=text],#roleScheduleBlock select{width:100%;min-height:34px;border:1px solid var(--line,rgba(0,0,0,.14));background:transparent;border-radius:8px;padding:0 10px;font:13px var(--serif,serif);color:var(--ink,#111)}
#roleScheduleBlock .rs-check{flex-direction:row;align-items:center;gap:8px;margin-top:12px}
#roleScheduleBlock .rs-check input{width:14px;height:14px}
#roleScheduleBlock .rs-actions{display:flex;align-items:center;gap:12px;margin-top:14px;flex-wrap:wrap}
#roleScheduleBlock .rs-save{font:10px var(--mono,"Courier New",monospace);letter-spacing:1.2px;color:var(--ink,#111);min-height:32px}
#roleScheduleBlock .rs-state{font:9px var(--mono,"Courier New",monospace);letter-spacing:.5px;color:var(--muted,#888);line-height:1.5}
```

## 06 交互说明

1. 打开子页 → 拉真实角色列表（`ai_custom_characters`），默认选第一个角色。
2. 选角色 → `GET /api/characters/{id}/schedule`；`configured:true` 时回填时区、允许、忙碌、休息、外出；
   `configured:false` 时清空，状态显示"尚未保存 · 该角色不会进入云端调度"。
3. 保存 → 前端校验：时间为 `HH:MM`、允许开始/结束必填、时区必须是合法 IANA；
   不通过只提示、**不发请求**。
4. 通过 → `PUT /api/characters/{id}/schedule`，body：
   `{ timeZone, schedule: { active:[{start,end}], busy:[], asleep:[], away:false } }`
5. 成功 → 状态改为"已保存"；失败 → 显示服务端错误，不伪装成功。
6. 切换角色不会把上一个角色的值带到下一个角色。

## 07 已知限制（请一并裁定）

| 事项 | 现状 |
| --- | --- |
| 同子页「允许角色主动联系」总开关 | **没有脚本绑定**，点了不会保存；作息是否真正放行还受全局自治开关限制 |
| 真实云端投递 | NOT VERIFIED：本地无真实账号与云端环境，无法验证"到点真的主动联系/被窗口抑制" |
| 与 04 屏「云端与设备」的时段区 | 两处都涉及时段语义，是否合并或只保留一处，需要产品口径 |
| 深色模式 | 该块只跟随子页现有变量，没有独立深色设计 |

## 08 请所有者 / GPT 裁定

1. 这块折叠 UI 是否保留？位置（子页末尾）与收起默认是否接受？
2. 字段集合是否够用：允许 / 忙碌 / 休息 / 外出 + 时区，是否需要"按星期"维度？
3. 「允许角色主动联系」总开关是否授权接线（涉及调度语义与后端已有字段）？
4. 文案是否保留中英混排（`CONTACT WINDOW`）与等宽小标题风格？
5. 批准前维持现状：不扩展、不换色、不加动画。