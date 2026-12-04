# Epic historical giveaway sources

Retrospective review completed on **2026-12-04 at 05:11:14 UTC**. These four records describe ended promotions, not offers observed by this site while they were live. `historyReview.checkedAt` is the research time; no `verifiedAt`, original price, region or current availability is asserted.

The research tool returned indexed text from the official Epic pages below, including article dates, campaign terms and product descriptions. Three ordinary requests to the Subnautica, Frostpunk and Death Stranding announcement URLs returned **HTTP 403 at 05:07:57 UTC**. They were not retried or bypassed. This review does not describe those origin requests as successful reads. The Epic FAQ was readable through the web tool at **05:10:08 UTC**. All source URLs are retained so the evidence and limitations can be revisited.

`productId` uses the observed Epic product-page slug because no catalog namespace was independently established. The short game summaries are original paraphrases of the corresponding official product descriptions. Current prices, ratings and specifications in search-index copies were not imported as historical facts. Artwork was added separately from the official Steam metadata described below; no image files were downloaded to the repository.

## Subnautica

- [Epic's store launch announcement](https://store.epicgames.com/news/the-epic-games-store-is-now-live?lang=no) explicitly schedules December 14–27, 2018.
- [The December 14 giveaway announcement](https://store.epicgames.com/news/get-the-gift-of-subnautica-now-available-free-for-a-limited-time/?lang=en-US) confirms a permanent copy and a December 27 cutoff at 11:59 PM EST. Store the stated minute as **2018-12-28T04:59:00Z**; preserve the start as a calendar date.
- [Official game description](https://store.epicgames.com/p/subnautica/?lang=en-US) supports ocean exploration, survival, equipment crafting and habitat construction.

## Among Us

- [The developer's article on Epic](https://store.epicgames.com/news/grab-your-crew-get-among-us-for-free-this-week?lang=uk) explicitly dates the giveaway May 27–June 3, 2021.
- [Epic's week-two announcement](https://store.epicgames.com/news/week-2-of-epic-mega-sale-brings-new-deals-and-a-new-free-game?lang=no) confirms continued ownership and June 3 at 11 AM Eastern as the deadline: **2021-06-03T15:00:00Z**. No exact opening hour was supplied.
- [Official PC product](https://store.epicgames.com/p/among-us) supports the original task/sabotage/voting summary. This is not the mobile free-to-play offer or a cosmetic bundle.

## Frostpunk

- [Epic's June 3, 2021 announcement](https://store.epicgames.com/news/week-3-of-epic-mega-sale-brings-even-more-new-deals-and-frostpunk-for-free?lang=no) announces immediate free claiming, permanent retention and a June 10 deadline at 11 AM Eastern: **2021-06-10T15:00:00Z**.
- The start date is supported by the publication date and its immediate-availability statement; an exact opening time is unknown.
- [Official base-game description](https://store.epicgames.com/p/frostpunk?lang=en-US) supports city survival, heat, resources and laws. The historical record makes no claim that the separate season pass was included.

## DEATH STRANDING

- [Epic's week-one announcement](https://store.epicgames.com/news/epic-mega-sale-week-one-highlights?lang=fi) explicitly supplies **11 AM ET, May 18–25, 2023**, converted to **15:00 UTC** on both dates. It distinguishes the free standard game from the discounted Director's Cut upgrade.
- [Epic's FAQ](https://www.epicgames.com/site/epic-games-store-faq?lang=en-US) explains retention of claimed weekly games after the offer; it supplies the retention rule alongside the campaign-specific announcement.
- [Official standard-game page](https://store.epicgames.com/p/death-stranding/?lang=en-US) and the announcement support deliveries, hazardous travel and reconnecting settlements. No current sale status is asserted, and no Director's Cut entitlement is added.

## Candidates not included

- **Control:** the indexed [final-week announcement](https://store.epicgames.com/news/the-final-week-of-the-epic-mega-sale-brings-even-more-deals-discounts?lang=cs) is dated June 10, 2021 but gives June 10 as Control's deadline. Its separate June 17 date applies to other promotional items. This contradiction was not silently corrected from third-party lists.
- **Grand Theft Auto V: Premium Edition:** [Rockstar's May 14, 2020 announcement](https://www.rockstargames.com/newswire/article/o349k55255a257/GTAV-Premium-Edition-Available-Free-on-the-Epic-Games-Store-Until-May-) supports a permanent giveaway ending May 21 at 11 AM ET. The exact historical Premium-edition product identity was not resolved against the newer Epic listings, so this batch does not attach it to the current Enhanced edition.
- **Tomb Raider trilogy:** not selected; this pass did not establish sufficiently clear first-party campaign evidence for each exact edition.

## Artwork provenance

Four ordinary requests to Steam's official product metadata returned **HTTP 200** and `success: true` on **2026-12-04 at 05:14:26 UTC**. Each identified a `game` with the requested app ID, matching title, developer and publisher. The descriptions agree with the corresponding Epic base games reviewed above. In particular, app 1190460 is titled **DEATH STRANDING**, by KOJIMA PRODUCTIONS and 505 Games; it is not the Director's Cut product.

The `image` values are the exact `header_image` URLs returned by those responses, including their query strings. These are illustrations of the same games, not evidence of a Steam giveaway, Epic offer dates, edition upgrades, or identical store features. Their appearance during the historical campaign is not asserted. The activity review time remains unchanged.

| Game | Official metadata source | Response time UTC | Observed artwork URL |
| --- | --- | --- | --- |
| Subnautica | [Steam app 264710](https://store.steampowered.com/api/appdetails?appids=264710&cc=US&l=english) | 05:14:26.931 | [Official header](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/264710/header.jpg?t=1777456112) |
| Among Us | [Steam app 945360](https://store.steampowered.com/api/appdetails?appids=945360&cc=US&l=english) | 05:14:26.895 | [Official header](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/945360/d611f3f87743b5121532023b1d3ee2dd0e96e772/header.jpg?t=1793821899) |
| Frostpunk | [Steam app 323190](https://store.steampowered.com/api/appdetails?appids=323190&cc=US&l=english) | 05:14:26.943 | [Official header](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/323190/abcd2bf3c275092d637d7dd98e0061dbdd2fd2da/header.jpg?t=1795519075) |
| DEATH STRANDING | [Steam app 1190460](https://store.steampowered.com/api/appdetails?appids=1190460&cc=US&l=english) | 05:14:26.896 | [Official header](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1190460/header.jpg?t=1766014863) |

No present-day giveaway availability verification, local catalogue merge, database synchronization, image download, commit, push or deployment was performed by this research step.
