# 09 ｜第四轮第三批收尾：钱包 / 购物 / 外卖正式页面接入报告

施工日期：2026-12-18  
分支：`codex/inspect-life-core-1218`  
代码提交：`bf8a0c0d459a99fc17d4441770eb1ebbb6603750`  
开工基线：`3210c52af92b6b5bd56aa631467ae8bc0188b8b6`

> 本批只做第三批领域服务与既有正式页面的接入，不进入第四批。未合并 `main`，未部署生产 Worker，未删除旧数据，未执行 `reset --hard`、`git clean` 或强制推送。

## 一、本批实际修改文件

### 页面与桥接

- `wallet/wallet.html`
  - 在 `wallet-ledger.js` 前加载角色存储作用域脚本。
  - 未改动已签收钱包视觉结构和 CSS。
- `wallet/shop.html`
  - 加载角色存储作用域与购物 Life 页面桥接。
  - 暴露只读商品目录给桥接层，不改变默认商品渲染。
- `wallet/takeout.html`
  - 加载角色存储作用域与外卖 Life 页面桥接。
  - 暴露只读店铺目录给桥接层，不改变默认店铺渲染。
- `wallet/js/role-wallet-scope.js`（新增）
  - 仅当 URL 存在 `?id=<roleId>` 或 `?roleId=<roleId>` 时，对 `workData`、`finance_records`、购物车、订单、外卖车、外卖订单和支付 pending 键做角色 key 映射。
  - 无角色参数时完全保持旧全局 key，不迁移、不复制、不改名。
  - 商品目录、角色卡、聊天等共享数据不做角色前缀隔离。
- `wallet/js/life-asset-gateway.js`（新增）
  - 购物和外卖服务调用的资产契约适配层。
  - 底层仍调用 `WalletLedger.transactUnderLock()` 和同一个 `workData` 余额，不创建第二套余额。
  - 支付幂等键：`order-payment:<orderId>`。
  - 退款幂等键：`order-refund:<orderId>`。
  - 使用 `maomao-wallet-workData-v1` Web Lock 串行化支付和退款。
- `wallet/js/shop-life-bridge.js`（新增）
  - 角色模式下把既有购物 DOM 操作接到 `ShoppingService`。
  - 支持商品浏览、收藏/取消收藏、加购、数量增减、删除、结算、余额支付、失败重试、订单列表、订单详情和退款。
- `wallet/js/takeout-life-bridge.js`（新增）
  - 角色模式下把既有外卖 DOM 操作接到 `TakeoutService`。
  - 支持店铺/菜品浏览、加购、数量修改、配送费、结算、余额支付、失败重试、订单恢复、商家接单/配送/送达状态和退款。
  - 在既有店铺页头部增加一个同风格订单入口，未另建演示页。

### 领域服务补齐

- `inspect-phone/life/apps/shopping-service.js`
  - 增加 `refundOrder()`，订单状态增加 `refunded`。
  - 退款通过注入的资产服务入账，并记录退款流水关联。
- `inspect-phone/life/apps/takeout-service.js`
  - 增加 `setQuantity()` 和 `refundOrder()`。
  - 订单状态增加 `refunded`，保留配送状态字段。
- `tests/wallet-commerce-life.browser.mjs`（新增）
  - 从真实页面点击执行钱包、购物、外卖、退款、刷新、隔离和异常路径。
- `package.json`
  - 增加 `npm run test:wallet:commerce:browser`。

## 二、实际接入接口

### 资产边界

角色购物/外卖不直接修改 `workData`，统一通过：

```text
ShoppingService.finance.payForOrder(...)
ShoppingService.finance.refundOrder(...)
TakeoutService.finance.payForOrder(...)
TakeoutService.finance.refundOrder(...)
```

运行时注入的实现是 `WalletAssetGateway`，其内部调用既有 `WalletLedger`。因此：

- `AssetService / WalletLedger` 仍是余额和账本边界。
- `ShoppingService` 仍是商品、购物车、订单和购物状态边界。
- `TakeoutService` 仍是店铺、菜品、外卖车、配送费和配送状态边界。
- 三个服务没有合并成万能服务。
- 页面没有绕过服务直接写购物/外卖 Life Root。

### 角色存储 Key

显式角色进入时，旧钱包物理键示例：

```text
workData:role.<encodedRoleId>
finance_records:role.<encodedRoleId>
shop_cart:role.<encodedRoleId>
shop_orders:role.<encodedRoleId>
shop_checkout_pending_v1:role.<encodedRoleId>
takeout_cart:role.<encodedRoleId>
takeout_orders:role.<encodedRoleId>
takeout_checkout_pending_v1:role.<encodedRoleId>
```

购物和外卖领域订单仍写入第三批定义的 Life App Root：

```text
inspect_life_app_v1:shopping:local-demo:role.<roleId>
inspect_life_app_v1:takeout:local-demo:role.<roleId>
```

这里存在两类数据：旧钱包/旧订单兼容键与 Life 订单 Root。余额没有双份；但订单数据在角色模式下以 Life Root 为准，旧 `shop_orders` / `takeout_orders` 只作为旧支付锁和兼容存储，未做历史订单迁移。

## 三、真实页面操作记录

浏览器测试命令：

```bash
npm run test:wallet:commerce:browser
```

最终结果：

```text
WALLET_COMMERCE_LIFE_BROWSER_OK wallet/shop/takeout/pay/refund/refresh/isolation/insufficient/8-width
```

测试使用 Playwright 本地 Chromium，从 `wallet/wallet.html?id=...`、`wallet/shop.html?id=...`、`wallet/takeout.html?id=...` 点击真实 DOM，而非只直接调用 Node 服务。

覆盖路径如下：

1. 新角色钱包首次进入，默认余额 `1000.00`。
2. 点击充值，输入 `50`，确认后余额变为 `1050.00`。
3. 展开交易明细，页面出现“充值”记录。
4. 进入购物页，打开“磨砂黑中性笔套装”详情。
5. 点击收藏，`ShoppingService.listFavorites()` 数量变为 1；再次状态由同一服务维护。
6. 加入购物车，角标和购物车数量更新。
7. 返回列表进入购物车，执行结算和确认支付。
8. 支付成功后弹出原小票结构，钱包余额从 `1050` 变为 `1001`。
9. 对同一已支付订单再次调用 `payOrder()`，返回 `duplicate: true`，余额仍为 `1001`。
10. 打开订单列表并刷新页面，订单和商品信息仍可恢复。
11. 进入订单详情执行退款，状态变为“已退款”，余额恢复为 `1050`。
12. 外卖页选择“巷子里的小面”，加购后结算，配送费 `¥0` 被计入订单。
13. 支付 `16` 后余额变为 `1034`，订单进入已支付状态。
14. 在订单面板依次执行商家接单、骑手取餐、确认送达，状态变为“已送达”。
15. 选择“深夜烧烤摊”，菜品 `25 + 配送费 3 = 28`，购物车和结算页均显示 `¥28`。
16. 刷新外卖页后，历史订单和配送费仍可恢复。
17. 重新打开钱包核对余额和流水：最终余额 `1006`。
18. 检查 `workData.history` 与 `finance_records`：
    - 无重复交易 ID。
    - 消费/退款流水均有对应财务投影。
    - 收入合计 `99`：充值 `50` + 购物退款 `49`。
    - 支出合计 `93`：购物 `49` + 外卖 `16` + 外卖 `28`。
19. 切换到新角色 B：
    - 钱包余额为独立默认值 `1000`。
    - 购物订单、购物车、收藏均为空。
    - 外卖订单和购物车为空。
20. 使用余额 `10` 的贫困角色购买 `49` 商品：
    - 支付被拒绝，余额仍为 `10`。
    - 购物车保留 1 件商品。
    - 订单进入 `payment_failed`。
    - 页面显示余额不足/重试支付入口。
21. 在 `360、375、390、393、412、430、600、768px` 下检查钱包页横向溢出，均通过。

## 四、回归命令与结果

### 生活领域服务

```bash
npm run test:inspect:life
```

结果：`18/18 passed`。

### 旧查手机契约

```bash
npm run test:inspect:contract
```

结果：`16/16 passed`。

### 已签收钱包视觉与旧账本

使用独立预览端口执行：

```bash
BASE_URL=http://127.0.0.1:4202/ npm run test:wallet:satisfied:browser
```

结果：`17/17 passed`，包含：

- 360–768px 无横向溢出。
- 充值写入正式 `workData`。
- 超额提现拒绝且弹窗保留。
- 账单、筛选、刷新恢复。
- 亲密付旧入口保留。
- 无未捕获 JS 错误。

### 生产构建

```bash
npm run build
```

结果：构建成功，`postbuild` 3/3 通过。构建回执中打印的基线 SHA 仍是旧脚本内置值，不代表本提交；本报告以 Git 实际 SHA `bf8a0c0d...` 为准。

## 五、兼容性与实现边界

1. **无 `?id` 的主入口保持旧链路。**  
   主桌面进入钱包/购物/外卖时不启用新的 Life 页面桥接，原有 `WalletLedger`、亲密付、角色亲属卡、聊天通知和物流模拟继续保留。

2. **角色模式是新增的隔离入口。**  
   从查手机或其他角色容器携带 `?id=<roleId>` 进入时，启用角色钱包 key 和 Life 购物/外卖订单服务。当前尚未改造查手机内部导航，使其自动把当前 `roleId` 带到这三个页面。

3. **未做旧订单迁移。**  
   旧 `shop_orders`、`takeout_orders` 和 `finance_records` 不删除、不覆盖。角色模式的新订单写入 Life Root；旧订单不会自动出现在新订单列表。

4. **角色模式暂未桥接亲密付/亲属卡。**  
   为避免在未完成额度、聊天通知和幂等补偿验证前替换旧支付方式，角色 Life 桥接当前只提供钱包余额支付与退款。无角色主入口仍完整保留旧支付方式。

5. **“账户切换”目前是 URL 角色作用域切换。**  
   钱包页原有银行卡视觉尚未改造成多账户选择器；`WalletAssetGateway` 对应一个兼容旧 `workData` 的主零钱账户。

## 六、未完成风险与下一批前建议

- 尚未在真实 Android、iOS、iPadOS、Safari/WebKit、PWA 安装态、软键盘和安全区上验收；本地 Chromium 不能替代真机。
- 尚未验证认证 Worker 注入账号下的多账号隔离；当前覆盖的是本地演示账号和 URL 角色隔离。
- 查手机桌面到钱包/购物/外卖的 `?id=` 导航接线尚未完成，因此真实用户从查手机点击进入时仍可能落到无角色主入口。
- 旧全局订单与角色 Life 订单尚未做只读合并或幂等迁移；需要单独授权迁移方案，不能在本批直接改写旧数据。
- 购物“立即购买”仍保留旧临时购物车支付路径；本批主验收覆盖购物车结算，未把立即购买完全切到 `ShoppingService.checkout()`。
- 外卖起送价目前服务支持 `minOrder`，但旧页面数据没有可靠数值字段；本批只明确了配送费，未推断“满 20 免配送”为起送价。
- 未进行生产部署、Worker 修改、PR 合并或 main 合并。

## 七、签收判断

本批完成了可点击的角色隔离业务闭环和本地浏览器证据，但由于**查手机真实入口接线、旧订单迁移策略、亲密付/亲属卡在角色模式下的统一契约、真机与认证账号验收仍未完成**，当前不建议按 `95/100` 最终签收。

建议本批在此暂停并提交报告，不自动进入第四批。下一步应先决定：

1. 是否授权“旧全局钱包数据 → 默认 `me` 角色”的一次性幂等迁移/只读合并；
2. 是否把查手机导航统一接上 `?id=<roleId>`；
3. 是否将亲密付和亲属卡抽象为资产网关的其他支付方式，而不是在购物/外卖页面各写一套。
