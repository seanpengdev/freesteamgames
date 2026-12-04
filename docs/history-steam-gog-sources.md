# Steam and GOG historical giveaway evidence

Research reviewed on **2026-12-04 at 05:13:15.244 UTC**. These six records describe ended offers, researched retrospectively. `historyReview.checkedAt` records this review, not an offer verification performed in 2013–2024. No `verifiedAt`, current claimability, historic price, or region has been inferred.

The source file is `data/history-steam-gog.json`. It contains three Steam games and three GOG games, representing five promotions: the two Syberia games were offered together. Descriptions are original summaries of the corresponding official product descriptions. Images, where present, are exact `og:image` URLs observed in the official product HTML; no images were downloaded. Present-day artwork and descriptions are not represented as snapshots of the original offer.

## Left 4 Dead 2 — Steam app 550

- **Offer evidence:** Valve's [Holiday Gift Giving Time!](https://www.l4d.com/blog/post.php?id=12152), dated December 25, 2013. It explicitly promises permanent ownership and sets the cutoff at December 26, 10 AM PST. It also required installing the game during the offer; merely treating the promotion as a timed trial would misstate it.
- **Stored window:** `2013-12-25` → `2013-12-26T18:00:00Z`. The source supplies no opening hour. PST is UTC−08:00.
- **Product and description:** [Left 4 Dead 2 on Steam](https://store.steampowered.com/app/550), linked directly by Valve's announcement, confirms the app identity and cooperative shooter setting. The summary describes survivors, infected enemies and the southern US campaigns.
- **Access limit:** An initial request to the trailing-slash product URL displayed an age-verification page; no verification was attempted. The announcement's own product link was readable through the web tool. No image URL was guessed.

## Half-Life 2 — Steam app 220

- **Offer evidence:** Valve's [Half-Life 2 20th Anniversary Update on Steam News](https://store.steampowered.com/news/posts/?appids=620,550,240,220&enddate=1731778634), dated November 15, 2024, explicitly offers permanent ownership until November 18 at 10 AM Pacific.
- **Independent official representation:** [Steam's public news API](https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid=220&count=10&maxlength=0&enddate=1731801600&feeds=steam_community_announcements) returned announcement GID `1783238125259453`, published at `2024-11-15T22:17:06Z`, with the same offer terms. Read successfully at `2026-12-04T05:13:15.244Z`. Publication time is not treated as the precise offer start.
- **Stored window:** `2024-11-15` → `2024-11-18T18:00:00Z`; Pacific time on that November date is UTC−08:00.
- **Product and description:** [Half-Life 2 on Steam](https://store.steampowered.com/app/220/), read at `2026-12-04T05:10:23.907Z`, supports the Gordon Freeman/Alyx Vance resistance premise and physics-focused first-person gameplay. Its HTML supplied the stored image URL. This record does not create separate giveaway entries for bundled episodes.

## Warhammer: Vermintide 2 — Steam app 552500

- **Offer evidence:** Fatshark's [7 Years of Tide Celebration](https://www.vermintide.com/news/7-years-of-tide-celebration), published November 3, 2022, explicitly identifies a Steam free-to-keep promotion from November 3 to November 7.
- **Stored window:** `start: 2022-11-03`, `endDate: 2022-11-07`. No hour or timezone appears in that offer statement. No habitual Steam cutoff has been substituted for the missing detail.
- **Product and description:** [Warhammer: Vermintide 2 on Steam](https://store.steampowered.com/app/552500/), read at `2026-12-04T05:10:24.636Z`, identifies the base game, four-player cooperation, first-person melee combat, heroes, Skaven and Chaos enemies. Its HTML supplied the stored image URL. Paid expansions are not included by inference.

## Syberia and Syberia II — GOG products 1207658848 / 1207658849

- **Offer evidence:** [Giveaway: Syberia I & II pack](https://www.gog.com/forum/general/giveaway_syberia_i_ii_pack_c2e48/page1), specifically the first post by **GOG.com**, with the **Editor** role, dated July 14, 2021. It offers complimentary copies of both games and gives July 17 at 1 PM UTC as the deadline. This is GOG's staff announcement, not a player reply. Read at `2026-12-04T05:09:17.346Z` and subsequently checked through the web tool.
- **Stored window for both:** `2021-07-14` → `2021-07-17T13:00:00Z`. The opening hour is absent. Two game records represent this one paired giveaway.
- **Product identity and descriptions:** [Syberia](https://www.gog.com/en/game/syberia), read at `2026-12-04T05:08:47.505Z`, exposes product ID `1207658848`; [Syberia II](https://www.gog.com/en/game/syberia_2), read at `2026-12-04T05:08:48.683Z`, exposes `1207658849`. The first follows Kate Walker's factory-sale assignment and search for Hans Voralberg; the sequel continues their mammoth expedition. Product descriptions and point-and-click/puzzle metadata support the summaries. Both pages supplied the image URLs.
- **Edition boundary:** These are the original games, not a remaster. The old news route now redirects to GOG's homepage, so the preserved official staff post is the evidence link.

## Metro: Last Light Redux — GOG product 1430740172

- **Offer evidence:** The first **GOG.com / Editor** post in [Winter Sale Finale Starts with Metro: Last Light Redux Giveaway!](https://www.gog.com/forum/general/winter_sale_finale_starts_with_metro_last_light_redux_giveaway_839a8/page1), dated December 30, 2020, announces the game giveaway for 48 hours and specifies January 1, 2021 at 2 PM UTC. Read successfully at `2026-12-04T05:09:36.584Z`.
- **Stored window:** `2020-12-30` → `2021-01-01T14:00:00Z`. The exact start hour is not reconstructed from the duration. The post's separate January 4 sale deadline is not used for the giveaway.
- **Product and description:** [Metro: Last Light Redux on GOG](https://www.gog.com/en/game/metro_last_light_redux), read at `2026-12-04T05:08:49.834Z`, exposes product ID `1430740172`, describes Artyom's Moscow setting and supports shooter/stealth gameplay. Its HTML supplied the stored image URL. Later preservation updates mentioned on today's product page are not attributed to the 2020 giveaway.

## Inclusion limits

The historical offers above are full, normally sold games given away as copies, not free weekends, demos, DLC-only promotions, subscriptions, keys or points-based redemptions. Steam announcements explicitly establish retained ownership; GOG's staff announcements describe complimentary game copies or a game giveaway through the store. They do not describe expiring access. No geographic universality or present-day availability is asserted.

Half-Life's 25th-anniversary promotion was considered but omitted because the official page currently available did not retain the complete historical deadline. No third-party recollection was used to fill that gap.
