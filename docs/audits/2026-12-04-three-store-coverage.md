# 三店限免覆盖审计

2026 年 12 月 4 日，对 Steam、Epic Games Store 和 GOG 的当前可领取活动进行一次有限范围的覆盖核对。发现阶段使用 SteamDB、FreeToKeep、GamerPower 和 Indie Game Bundles，再以商店或开发商的官方证据判断资格。逐条观察时间、来源和访问失败见分店报告。

**结果：确认漏收 0 款，本地没有新增游戏。** 在本轮取得的证据中，可确认符合现有口径的当前活动有 2 款，均已收录。这不是对整个商店或所有地区“绝无漏收”的保证；精选源之外的活动、访问受限页面及待核实线索仍是覆盖边界。

## 本轮口径与现有覆盖

沿用当前网站的收录规则：原本付费的完整 PC 游戏，在限定期限内无需订阅、积分、优惠券或外部激活码，直接从 Steam、Epic 或 GOG 免费领取并永久保留；当前验证市场是美国。免费试玩、DLC、移动端、永久免费游戏及历史活动不计入当前可领数量。英语页面或美元符号本身不能证明美区资格。

| 商店 | 本轮确认符合口径的当前活动 | 本地已覆盖 | 确认漏收 |
|---|---|---:|---:|
| Steam | 未确认到符合条件的当前限免本体 | 0 | 0 |
| Epic | Strange Antiquities | 1 | 0 |
| GOG | Overclocked: A History of Violence | 1 | 0 |

Epic 官方美区活动为《Strange Antiquities》，截止 **2026-12-10 16:00 UTC**。GOG 官方赠送区为《Overclocked: A History of Violence》，截止 **2026-12-05 14:00:59 UTC**。GOG 的免费资格来自首页赠送横幅；嵌套商品价格仍为 USD 14.99，不能误写成商品购物车现价为零。两个活动都与已有记录匹配，未创建重复记录。[Epic 官方活动源](https://store-site-backend-static.ak.epicgames.com/freeGamesPromotions?locale=en-US&country=US&allowCountries=US) · [GOG 领取入口](https://www.gog.com/en/#giveaway)

## 竞品为什么看起来更多

05:36:55 UTC 取得的 [FreeToKeep 首页](https://freetokeep.gg/) 显示 **17 个 live offers**。按该页当时的来源标签拆分：

| 活动类型 | 活动数 | 与本网站当前范围的关系 |
|---|---:|---|
| 直接从三店领取的 PC 游戏 | 3 | Strange Antiquities、Overclocked 已覆盖；MAFIA HOTEL 待核实 |
| Prime Gaming | 11 | 需要会员，兑换至 GOG 或 Epic 不代表该商店正在直接免费送出 |
| Epic 手机端 | 2 | 同一游戏 Hidden around the World 的 Android / iOS 活动，在首页合并成一张卡 |
| Stove | 1 | Don't Touch Mine，当前三店范围之外 |

活动数不等于不同游戏数；页面中的付费 bundle 广告、即将揭晓项目及免费周末也不属于当前限免本体。不能把竞品的 17 个活动与本站的 2 款直接 PC 限免简单相减，当作漏收数量。

## 保留的线索与未补录原因

| 线索 | 结论与后续所需证据 |
|---|---|
| [MAFIA HOTEL](https://store.epicgames.com/en-US/p/mafia-hotel-eaea4c) | GamerPower、FreeToKeep 均列出，Epic 精选源没有。此前官方观察显示非美元报价；本轮官方索引中的美元符号仍不足以证明美区资格。需取得当期官方美区商品/活动标识、无条件零元入库与有效截止时间，再走已有 Epic 人工核验流程。没有列入精选不等于没有活动。 |
| [Call of Juarez Gunslinger](https://store.steampowered.com/app/204450/) | SteamDB 仅列为可能将来的活动，商品映射也有推断成分。官方本轮读取停在年龄确认页，未确认当前零元永久许可。保留观察，不发布“正在免费”。 |
| [World of Warships — Starter Pack: Ishizuchi](https://store.steampowered.com/app/844890/) | 发现源列的是礼包；先前官方资源提示地区不可用。没有本轮美区完整本体证据，且未重试受限资源。它不是已确认漏收的完整游戏。 |
| [I Missed the Apocalypse](https://store.steampowered.com/app/4901850/?cc=US&l=english) | 官方开发商公告确认：2027-01-12 从免费转为收费，已入库玩家可保留。它属于“转付费前可免费入库”，与当前“原付费游戏限免”的分类不同。本轮没有更改范围；这是比混入试玩或 DLC 更有价值的后续扩展方向。公告未提供精确切换小时。 |

SteamDB 中标题异常显示为自身网址的条目，实际商店链接指向 Counter-Strike 2（app 730）；官方显示当前为免费游玩游戏，不是新发现的付费游戏限免。其余已核对的当前 Steam 项主要是免费周末、DLC 或外部积分换激活码。Indie Game Bundles 的当前 Epic/GOG 线索同样指向已收录的两款游戏；旧文章与外部 Steam key 不转成当前直领活动。[SteamDB 免费活动](https://steamdb.info/upcoming/free/) · [Indie Game Bundles 限时免费栏目](https://www.indiegamebundles.com/category/free/temporarily-free/)

## 数据源边界与后续优先级

Steam 自动发现使用 GamerPower 和商店精选；本次补充了 SteamDB 与媒体线索。Epic 精选接口不是全站活动目录，MAFIA HOTEL 正说明需要继续发现精选之外的活动。GOG 本次核对了美区首页配置、赠送区及官方新闻，没有发现第二项可验证的当前赠送，但没有穷举全站全部商品。

部分 FreeToKeep 分店请求发生 DNS / 连接错误，没有 HTTP 状态；另一次普通首页请求成功，报告共享了该次真实观察，没有把请求失败当成“零活动”。官方年龄、地区或访问限制处停止读取，未用替代身份、地区或接口绕过。搜索索引与旧观察均单独标明，不用于续期当前领取资格。

下一步最有价值的是补齐精选之外活动的官方证据，以及决定是否单列“免费转付费前入库”和外部 Steam key；增加更多重复拉取现有精选源，并不会自动扩大覆盖。本轮只完成审计，不改变收录范围或启动持续任务。

## 分店记录与本地交付

- [Steam 逐条审计](2026-12-04-steam-coverage.md)
- [Epic 逐条审计](2026-12-04-epic-coverage.md)
- [GOG 逐条审计](2026-12-04-gog-coverage.md)

分店报告保存在 Git；逐条 JSON 和部分原始响应保存在本地忽略目录 `.sites-runtime/coverage/user-audit-*`，其余临时响应路径见分店报告。未修改公开目录、Steam 候选队列、历史游戏、核验时间或数据库，也未执行 Git push、Cloudflare 发布或远程写入。

05:43:20 UTC 完成本地一致性检查：分店分类计数正确，报告的 5 个相对文件链接均可访问，目录 API 与四个 RSS 输出一致（全部 2、Steam 0、Epic 1、GOG 1）；现有 21 条游戏记录、核验时间和运行时代码未变。此次仅增加审计文档，无需重新构建页面。
