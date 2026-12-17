# 08 第三批施工报告：资产、购物、外卖领域服务

> 分支：`codex/inspect-life-core-1218`  
> 代码提交：`543baaaf58d549f59343e8872d97113cd8e64345`  
> 基线：`e766104532e4dc689201f3e89eaea68a1a7d8e57`

## 1. 本批实际范围

第三批优先补齐消费生活的底层一致性，不重做旧钱包视觉，也不把购物、外卖、账本合并成一个大模块。

新增三个互相独立的应用服务：

| 模块 | 代码路径 | 独立存储前缀 | 职责 |
| --- | --- | --- | --- |
| 资产 | `inspect-phone/life/apps/finance-service.js` | `inspect_life_app_v1:finance:*` | 账户、初始余额、收入、支出、转账、订单支付、退款、流水查询、余额重算 |
| 购物 | `inspect-phone/life/apps/shopping-service.js` | `inspect_life_app_v1:shopping:*` | 商品、搜索、收藏、购物车、订单、支付状态、发货/完成/取消状态 |
| 外卖 | `inspect-phone/life/apps/takeout-service.js` | `inspect_life_app_v1:takeout:*` | 店铺、菜品、购物车、起送价/配送费、订单、支付、制作/配送/送达状态 |

三个服务均通过 `LifeAppRepository` 按账号和角色隔离，业务数据与事件 outbox 分开保存；跨模块只调用公开服务方法，不直接读写对方 Repository。

## 2. 关键一致性设计

### 2.1 资产是真实流水，不是只保存一个余额数字

`FinanceService` 保存：

- `accounts[]`：账户 ID、名称、类型、币种、当前余额、时间戳。
- `items[]`：`opening`、`income`、`expense`、`transfer_in`、`transfer_out` 流水。

普通支出会在同一次应用 Root 写入中校验余额并更新账户余额；转账生成转出、转入两条流水和同一个 `transferGroupId`。

额外提供：

- `payForOrder({ orderId, amount, ... })`：订单支付。
- `refundOrder({ orderId, amount, ... })`：订单退款。
- `findByExternalKey()`：按支付外部幂等键查重。
- `recomputeBalance(accountId)`：从流水重算余额，用于发现余额字段漂移。

订单支付默认幂等键为 `order-payment:<orderId>`，同一订单重复调用不会产生第二条支出流水。

### 2.2 购物订单和外卖订单采用明确的支付状态

购物结算流程：

1. 校验购物车和商品金额。
2. 创建 `payment_pending` 订单。
3. 调用 `FinanceService.payForOrder()`。
4. 支付成功后写入 `paidAt`、`paymentTransactionId`，清空购物车并记录 `shopping.order_paid`。
5. 余额不足或资产服务不可用时，订单进入 `payment_failed`，保留购物车，不写支出流水。
6. 已支付订单可继续进入 `shipped`、`completed`；取消为独立状态操作。

外卖流程相同，但保留店铺、菜品、配送费、起送价和配送状态：

`payment_pending → paid/preparing → delivering → delivered`

支付失败时不会伪造配送状态，也不会扣款。

### 2.3 事件关联

购物或外卖订单的 `correlationId` 会传给资产支付流水和应用事件，因此可以从统一时间线查询同一次消费的：

- 订单创建/支付/状态变化事件；
- 资产支出事件；
- 后续退款或配送事件。

本批没有把购物车、商品目录、外卖菜品硬编码为所有角色共用的静态生活模板；这些数据由服务写入，后续可由 AI 生成层或导入层按角色补充。

## 3. 实际修改文件

- `inspect-phone/life/apps/finance-service.js`：新增资产与流水服务。
- `inspect-phone/life/apps/shopping-service.js`：新增购物服务。
- `inspect-phone/life/apps/takeout-service.js`：新增外卖服务。
- `inspect-phone/life/apps/index.js`：注册第三批服务，并保持 `createLifeApps(deps, options)` 兼容第一批/第二批调用方式；同时修正联动活动返回契约。
- `inspect-phone/life/index.js`：Life Core 出口增加 `finance`、`shopping`、`takeout`。
- `tests/inspect-life-commerce.test.mjs`：新增 4 组消费一致性测试。
- `package.json`：新增 `test:inspect:life:commerce`，并把消费测试并入 `test:inspect:life`。
- `inspect-phone/phone.html`：Life ESM 缓存版本更新为 `20261218life3`。

## 4. 测试与构建证据

### 4.1 Node 自动化

命令：

```bash
npm run test:inspect:life
```

结果：**18/18 通过**。

其中第三批覆盖：

1. 收入/支出更新余额、超额支出拒绝、订单支付幂等、流水重算。
2. 购物车金额计算、下单支付、订单与流水关联、刷新恢复。
3. 外卖起送/购物车/支付失败保护、支付成功后的配送状态流转。
4. 不同角色账户、订单和流水隔离。

旧查手机契约回归：

```bash
npm run test:inspect:contract
```

结果：**16/16 通过**。

### 4.2 浏览器回归

命令：

```bash
npm run test:inspect:life:apps:browser
```

结果：

```text
INSPECT_LIFE_APPS_BROWSER_OK 390/768 refresh/correlation/isolation
```

该浏览器测试仍主要覆盖第二批日历/备忘录/相册联动；第三批消费服务目前由 Node 真实存储测试覆盖，尚未新增独立 Playwright 点击流程。

### 4.3 生产构建

在当前 PowerShell 临时加入 Git 路径后执行：

```powershell
$env:Path = 'C:\Program Files\Git\cmd;' + $env:Path
npm run build
```

Vite 构建成功，postbuild 3/3 通过。构建回执显示的 `BUILD RECEIPT e7661045...` 是构建脚本记录的上一提交基线；本报告对应代码提交为 `543baaaf...`。

## 5. 数据存储

第三批没有迁移或覆盖旧钱包 `wallet`、外卖 `takeout.html`、购物 `shop.html` 数据，也没有修改正式数据库或生产 Worker。

新数据使用独立 key：

```text
inspect_life_app_v1:finance:<account-scope>:role.<encodedRoleId>
inspect_life_app_v1:shopping:<account-scope>:role.<encodedRoleId>
inspect_life_app_v1:takeout:<account-scope>:role.<encodedRoleId>
```

Root 仍为：

```text
kind = mao.inspect.lifeAppRoot
schema = 1
```

购物和外卖在通用 `items/outbox` 之外分别保存自己的 `products/cart/favorites` 或 `restaurants/cart` 集合；这些字段属于对应应用自己的 Root。

## 6. 尚未完成与已知风险

1. **旧可见 UI 仍未接通。**  
   本批完成的是可运行领域服务和持久化层，用户还不能在旧钱包、购物、外卖页面直接点击使用这些新服务；不能判定为完整产品页面签收。

2. **旧消费数据未迁移。**  
   旧钱包/订单数据仍保留在原 key 中。后续迁移必须先备份、按旧订单 ID 幂等导入，并保留用户手工账单，不能直接覆盖。

3. **退款和取消的业务规则仍需产品化。**  
   当前提供退款服务方法，但尚未实现“已发货订单不能自动退款”“外卖配送中取消需商家确认”等完整状态机和 UI 提示。

4. **商品、店铺和菜品还没有角色化生成器。**  
   当前可通过 `upsertProducts()`、`upsertRestaurants()` 写入测试或生成结果；尚未接入 AI 生活生成调度。

5. **未做真实支付。**  
   这里的支付是角色手机内的模拟账本流转，不接微信/支付宝/银行卡真实支付，也不代表真实资金能力。

6. **未做认证多账号、真机和真实 API 验收。**  
   当前隔离测试覆盖 Node 注入存储和此前本地演示浏览器模式；Worker 账号注入、Android/iOS/Safari/PWA、软键盘和真实模型仍未验证。

## 7. 回滚方式

本批只新增 Life 应用模块、测试和缓存版本号，未删除旧文件。回滚代码可执行：

```bash
git revert 543baaaf58d549f59343e8872d97113cd8e64345
```

新存储 key 与旧钱包/购物/外卖 key 分离，回滚代码不会删除旧业务数据；浏览器中的第三批测试数据可通过对应 `inspect_life_app_v1:finance|shopping|takeout:*` key 清理，但不建议在未备份前清理任何真实角色数据。
