# Epic Games Store 美区 PC 限免覆盖审计

2026 年 12 月 4 日北京时间 13:34 起，Epic 官方美区精选源返回 12 条原始商品记录。GamerPower 返回 2 条 PC 线索。FreeToKeep 首页另列有移动端活动和 3 个可兑入 Epic 的 Prime 预告。按标题去重共核对 17 个条目。其中 **1 个已覆盖，0 个确认漏收，1 个待核实，15 个超出当前免费入库范围**。这些数字描述本次可查来源；Epic 精选源的覆盖范围小于整个商店。[官方美区精选数据](https://store-site-backend-static.ak.epicgames.com/freeGamesPromotions?locale=en-US&country=US&allowCountries=US) · [GamerPower Epic 线索](https://www.gamerpower.com/api/giveaways?platform=epic-games-store&type=game)

## 可领取的本体与独立线索

| 候选 | 结论 | 证据 |
|---|---|---|
| Strange Antiquities | 已覆盖 | 美区官方记录为 Windows 完整本体，原价 USD 17.99，折后 USD 0，优惠券折抵为 0。赠送窗口为 **12 月 3 日 16:00 至 12 月 10 日 16:00 UTC**，即北京时间 12 月 4 日 00:00 至 12 月 11 日 00:00。商品 namespace 为 `ca2e8ee2cacc4b69abd275a50422b010`，本轮 offer ID 为 `72bd05148adb4e2cacb8b2efaa4c0297`，均与本地活动匹配。[官方商品](https://store.epicgames.com/en-US/p/strange-antiquities-e37660) · [Epic 对周免永久保留的说明](https://store.epicgames.com/c/indie-games?lang=en-US) |
| MAFIA HOTEL | 待核实 | GamerPower 和 FreeToKeep 当日首页均有该线索，本轮 Epic 美区精选源未列出。12 月 3 日 15:25 UTC 的官方页面曾显示 Windows 本体从 ¥190 降至免费、12 月 7 日 06:13 UTC 截止；该次观察显示的非美元价格不能证明美区权益。Epic 折扣目录的索引摘要列出本体从 $1.99 降至免费，但未标明报价地区、币种代码和截止时间。GamerPower 标注的 12 月 7 日 23:59 未说明时区。仍缺本轮美区商品或活动标识、美区 USD 原价与零元无条件入库证据，以及对应的官方美区截止时间。[商品](https://store.epicgames.com/en-US/p/mafia-hotel-eaea4c) · [Epic 折扣目录](https://store.epicgames.com/browse?category=Game&count=5&lang=en-US&priceTier=tierDiscouted&sortBy=currentPrice&sortDir=ASC&start=0) · [GamerPower 线索](https://www.gamerpower.com/mafia-hotel-epic-games-giveaway) · [FreeToKeep 线索](https://freetokeep.gg/game/mafia-hotel) |
| Hidden around the World | 超出范围 | FreeToKeep 实时首页和该游戏详情索引均把赠送平台标为 Epic Android、iOS；本轮没有发现对应的美区 PC 赠送记录。[竞品详情](https://freetokeep.gg/game/hidden-around-the-world) |

FreeToKeep 的即将开始区域还列入三项超范围的会员活动。12 月 10 日《ABRISS - Build to Destroy》、12 月 17 日《The Coma 2B: Catacomb》和 12 月 22 日《Unrailed!》均由 Prime Gaming 提供，Epic 是兑换平台。三项按各自游戏计入超范围数。[FreeToKeep 首页](https://freetokeep.gg/)

本轮本地目录原已收录《Strange Antiquities》，其 Epic 最近成功检查时间为 12 月 4 日 01:22:48 UTC。本次审计没有生成待导入的核验记录。

## 官方精选源其余 11 条

以下均归为超出当前免费入库范围。表中金额为官方美区报价，单位为美元。[官方美区精选数据](https://store-site-backend-static.ak.epicgames.com/freeGamesPromotions?locale=en-US&country=US&allowCountries=US)

| 商品 | 当时价格 | 判断依据 |
|---|---:|---|
| Them's Fightin' Herds | 19.99 | 没有促销窗口 |
| Model Builder: Complete Edition | 19.99 | 没有促销窗口 |
| Eternal Threads | 19.99 | 只有未来的部分折扣 |
| Ghostrunner 2 | 39.99 | 只有未来的部分折扣 |
| Lost Castle: The Old Ones Awaken | 3.99 | 商品类型为附加内容 |
| LISA: The Definitive Edition | 24.99 | 商品类型为捆绑包，当前有价 |
| Castlevania Anniversary Collection | 19.99 | 只有未来的部分折扣 |
| Monument Valley | 7.99 | 只有未来的部分折扣 |
| Luftrausers | 9.99 | 没有促销窗口 |
| TerraScape | 11.89 | 当前部分折扣，原价 16.99 |
| Mystery Game 1 - Holiday Sale 2026 | 占位报价 0 | 12 月 10 日 16:00 UTC 揭晓，商品类型为 `OTHERS`、分类为 `freegames/vaulted`。本地仅收录揭晓预告，尚无可领取的游戏本体。 |

## 核验边界

Epic 官方请求带有 `country=US` 和 `allowCountries=US`，在 05:34:49.831 UTC 返回 HTTP 200。GamerPower 于 05:34:49.156 UTC 返回 HTTP 200。FreeToKeep 的 Epic PC API 在本轮 DNS 解析超时，两次请求都没有收到 HTTP 状态码。另一并行检查在 05:36:55.564 UTC 正常取得 FreeToKeep 首页 HTTP 200，复核了两个 Epic PC 条目、一个仅移动端条目、一个揭晓预告和三个 Prime 预告；游戏详情的索引摘要仅用于交叉参考。此前已触发访问限制的 Epic 商品页及 GraphQL 路径，本轮沿用既有证据缺口。[竞品首页](https://freetokeep.gg/) · [竞品 API](https://freetokeep.gg/api/v1/offers?store=epic-pc&limit=200) · [先前的官方页面观察](../ITERATIONS.md)
