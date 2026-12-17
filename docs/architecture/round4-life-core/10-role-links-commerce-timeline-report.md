# 10 ｜第四轮优先级修订后增量：角色跳转与消费时间线

日期：2026-12-18  
分支：`codex/inspect-life-core-1218`  
代码提交：`beb32aec8dd75b591243404dc7676586d6df50f9`  
基线：`6117dcf42378b7234553114bf1fca7076a1ba315`

## 1. 本增量定位

修订版总控要求把资源优先投入角色身份、生活状态、统一事件、AI 生成、记忆和跨应用联动。本增量没有重做钱包 UI，也没有进入浏览器、邮箱或 Social，只补第三批页面接入后两个直接影响“角色独立生活系统”的断点：

1. 钱包模块内部跳转容易丢失 `roleId`。
2. 购物/外卖页面虽然调用了领域服务，但浏览器组合层此前使用空事件桩，支付、退款和配送状态没有进入统一 Life Timeline。

无 `?id=` 的主入口仍保持旧链路；未合并 `main`，未部署生产，未修改 Worker，未删除旧数据。

## 2. 实际修改文件

### 新增

- `wallet/js/role-link.js`
  - 仅当当前 URL 是明确角色模式时，为 `wallet/` 目录内页面链接补回 `id`。
  - 不向主桌面、账号页、商店管理后台等非钱包角色业务页追加角色参数。
  - 提供 `MaoRoleLinks.withRole()` 和 `MaoRoleLinks.go()`，并对钱包目录内同源 `<a href>` 点击做捕获式补参。
- `wallet/js/life-timeline-runtime.js`
  - 钱包页面到 `LifeRepository + LifeStateService + LifeEventService` 的浏览器组合层。
  - 复用当前角色存储和 `inspect_life_core_v1` Root，不新建第二套时间线。
  - 若页面存在认证 meta，则要求 `__MAO_ACCOUNT_SCOPE__` 与之一致；当前钱包页没有认证注入，因此使用 `local-demo`，不一致时停止时间线写入而不是猜测账号。

### 修改

- `wallet/wallet.html`
  - 加载角色链接脚本。
  - 亲密付、亲属卡跳转改用 `MaoRoleLinks.go()`。
  - 缓存版本更新为 `20261218life5`。
- `wallet/shop.html`
  - 加载角色链接脚本，桥接版本更新为 `20261218life5`。
- `wallet/takeout.html`
  - 加载角色链接脚本，桥接版本更新为 `20261218life5`。
- `wallet/close-pay.html`
  - 加载角色链接脚本；无历史记录回退钱包时保留角色参数。
- `wallet/family-cards.html`
  - 加载角色链接脚本；返回钱包和前往购物/外卖的链接可保留角色参数。
- `wallet/js/shop-life-bridge.js`
  - 用真实 `LifeEventService` 替换空事件桩。
  - 暴露 `MaoShopLife.timeline` 和初始化错误。
  - 时间线不可用时不阻断已经成功的支付/退款主业务，错误可观测，应用服务自身 outbox 仍保留重试事件。
- `wallet/js/takeout-life-bridge.js`
  - 同购物桥接，接入真实时间线并暴露 `MaoTakeoutLife.timeline`。
- `wallet/js/wallet-satisfied-bridge.js`
  - 同步更新亲密付/亲属卡跳转方式，供钱包满意版脚本复用。
- `tests/wallet-commerce-life.browser.mjs`
  - 增加购物支付/退款事件、购物与外卖共用同一时间线、角色事件归属和钱包内部角色跳转断言。

## 3. 现在可验证的业务路径

角色模式 URL：

```text
wallet/wallet.html?id=<roleId>
wallet/shop.html?id=<roleId>
wallet/takeout.html?id=<roleId>
```

本增量后：

1. 钱包 → 亲属卡 → 购物的页面跳转保留同一个 `id`。
2. 购物支付成功写入 `shopping.order_paid`。
3. 购物退款写入 `shopping.order_refunded`。
4. 同一订单的支付和退款事件共享 `correlationId`。
5. 外卖支付、配送状态和退款继续由 `TakeoutService` 记录事件。
6. 购物和外卖事件进入同一个角色 Life Root，可通过 `MaoShopLife.timeline.events.list()` 或 `MaoTakeoutLife.timeline.events.list()` 查询。
7. 事件均带当前 `roleId`，不会写到其他角色时间线。

亲密付和亲属卡的业务数据仍沿用原共享键与 `RoleFamilyCards` 设计；本增量只保证页面跳转不丢角色上下文，没有把这些共享额度配置改造成角色私有数据。

## 4. 测试结果

### 真实页面浏览器测试

命令：

```bash
$env:WALLET_LIFE_QA_PORT='4205'; npm run test:wallet:commerce:browser
```

结果：

```text
WALLET_COMMERCE_LIFE_BROWSER_OK wallet/shop/takeout/pay/refund/refresh/timeline/role-links/isolation/insufficient/8-width
```

覆盖原有充值、购物、外卖、退款、刷新恢复、余额不足、角色隔离和八档宽度，并新增：

- 购物支付/退款时间线事件及 `correlationId` 一致。
- 外卖支付和送达事件。
- 购物、外卖事件在同一 Life Timeline 中可联合查询。
- 时间线事件角色 ID 均为当前测试角色。
- 钱包 → 亲属卡 → 购物真实点击跳转后 URL 保留角色 ID。

### Life 领域服务

```bash
npm run test:inspect:life
```

结果：`18/18 passed`。

### 旧查手机契约

```bash
npm run test:inspect:contract
```

结果：`16/16 passed`。

### 已签收钱包视觉回归

使用独立预览端口 `4206` 和 `BASE_URL=http://127.0.0.1:4206/`：

```bash
npm run test:wallet:satisfied:browser
```

结果：`17/17 passed`，包含 360–768px 无横向溢出、充值/提现/账单/刷新恢复和亲密付旧入口。

### 构建

```bash
npm run build
```

构建成功，postbuild 3/3 通过。构建回执中的基线 SHA 是构建脚本内置值；本增量实际 SHA 以 `beb32aec8...` 为准。

## 5. 远端状态

开始本增量前和提交后均执行了 fetch 核对。推送前本地基线与 `origin/codex/inspect-life-core-1218` 同为：

```text
6117dcf42378b7234553114bf1fca7076a1ba315
```

代码提交 `beb32aec8...` 已在本地生成；报告提交和推送结果以本文件后续 Git 记录为准。

## 6. 仍未完成的关键缺口

1. **查手机内部入口尚未自动拼接 `roleId`。**  
   本增量解决的是 `wallet/` 目录内页面跳转；`inspect-phone/phone.html` 内旧钱包板块仍是虚构剧情视图，尚未新增或改造为跳转到正式钱包页的角色入口。

2. **认证 Worker 账号未接通。**  
   当前时间线运行时在无账号注入的钱包页使用 `local-demo`。真实账号、Worker meta、账号切换和云端角色归属仍需独立环境验证。

3. **AI 生活生成尚未接入钱包消费事件后的增量调度。**  
   统一事件已经落库，但还没有实现“消费后只生成相关状态/记忆候选”的调度器；不能宣称 AI 已基于这些订单实时生成角色生活。

4. **核心记忆读取仍未闭合。**  
   `LifeContextBuilder` 仍保留 core memory reader 扩展点，当前稳定读取的是长期记忆、世界书、角色卡和近期聊天。

5. **旧订单和旧钱包数据未迁移。**  
   无角色主入口继续使用旧全局数据；显式角色模式使用角色 key 与 Life 订单 Root。没有执行一次性迁移或双向合并。

6. **真机与 PWA 未验证。**  
   本地 Playwright/Chromium 不代表 Android、iOS、iPadOS、Safari/WebKit、软键盘、安全区、后台恢复或真实推送验收。

## 7. 结论

本增量是小范围、可回滚的身份链接与跨应用事件接线，没有改变已签收钱包视觉，也没有合并或部署主分支。它不能代表修订版总控全部完成；下一步最有价值的是先把查手机桌面/钱包入口的 `roleId` 导航契约接通，再做消费事件到 LifeState/AI 增量生成的明确调度。
