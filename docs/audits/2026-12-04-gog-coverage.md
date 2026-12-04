# GOG coverage audit — 4 December 2026

## Result

No confirmed missing current GOG giveaway was found. FreeToKeep and GamerPower each list one current GOG game, **Overclocked: A History of Violence**, which is already in the local catalog. No catalog, production database or source-health timestamps were changed.

This review covers normally paid complete PC base games that can be claimed without a subscription or key campaign and retained permanently in the US. It excludes trials, DLC, permanently free games, mobile-only offers and other stores.

## Requests and source status

All requests below completed normally with HTTP 200. Times are actual response-completion UTC, not publication times.

| Source | Read at (UTC) | What was inspected |
| --- | --- | --- |
| [freetokeep-home](https://freetokeep.gg/) | 2026-12-04T05:36:55.564Z | Current cards and coming-soon section |
| [freetokeep-gog](https://freetokeep.gg/gog) | 2026-12-04T05:36:55.571Z | 1 current offer; older history separate |
| [gamerpower-gog](https://www.gamerpower.com/giveaways/gog/free-games) | 2026-12-04T05:36:56.445Z | 1 current full-game offer; older offers marked Expired |
| [gog-home](https://www.gog.com/) | 2026-12-04T05:36:57.569Z | Public home and giveaway overlay link |
| [gog-us-config](https://sections.gog.com/v1/pages/2f?countryCode=US&locale=en-US&currencyCode=USD) | 2026-12-04T05:38:09.355Z | US/USD section configuration |
| [gog-blog](https://www.gog.com/blog) | 2026-12-04T05:38:09.557Z | Current blog landing page |
| [gog-giveaway](https://sections.gog.com/v1/pages/2f/sections/5fc1d634-cb15-4288-a390-3d4da7d981b6?countryCode=US&locale=en-US&currencyCode=USD) | 2026-12-04T05:38:31.078Z | Current giveaway identity, price metadata and deadline |
| [gog-news](https://sections.gog.com/v1/pages/2f/sections/3253383d-32fb-42bc-99fb-61f52f2ecd3b?countryCode=US&locale=en-US&currencyCode=USD) | 2026-12-04T05:38:31.055Z | 11 latest homepage news summaries |

The machine-readable evidence summary, exact URLs and response-body SHA-256 hashes are in [.sites-runtime/coverage/user-audit-gog-20261204.json](../../.sites-runtime/coverage/user-audit-gog-20261204.json). Temporary complete responses were retained at `/tmp/user-audit-<source-id>-20261204.json` for this session.

## GOG decision

| Candidate | Classification | Evidence and decision |
| --- | --- | --- |
| Overclocked: A History of Violence | already-covered | Official product ID **1438770870**; current US/USD public, nonpersonalized giveaway section; product type game; Windows; regular price **$14.99**; deadline **5 December 2026, 14:00:59 UTC**. Matches the existing catalog event. |
| Dead Age 2 | out-of-scope | FreeToKeep places it in history with 30 November 2026; GamerPower marks it Expired. No current giveaway evidence. |
| A New Beginning: Final Cut | out-of-scope | Historical/Expired, dated 2 November 2026 in FreeToKeep. |
| Bounty Train | out-of-scope | Historical/Expired, dated 5 October 2026 in FreeToKeep. |

Official entry: [GOG giveaway banner](https://www.gog.com/en/#giveaway). Named product: [Overclocked](https://www.gog.com/en/game/overclocked_a_history_of_violence). The US homepage configuration contains exactly one public GIVEAWAY_SECTION. Its deadline is returned as `2026-12-05T16:00:59.000+02:00`, converted above without rounding.

The nested product price still reports **$14.99 as both base and final**. That product object does not establish a zero-price shopping-cart offer; the giveaway section is the relevant discovery evidence. This audit does not invent `currentPrice: 0` from that product object, quote unseen permanence text, or claim the game. The already recorded classification is unchanged; no new candidate met the separate complete-evidence bar for insertion.

The current [official news section](https://sections.gog.com/v1/pages/2f/sections/3253383d-32fb-42bc-99fb-61f52f2ecd3b?countryCode=US&locale=en-US&currencyCode=USD) returned 11 items, from *Vultures — Scavengers of Death* through *Gladiatoria*. They concern releases, upcoming releases or the Boxes of the World collection feature; none advertises another free base-game giveaway. The [blog landing page](https://www.gog.com/blog/) provided no additional giveaway lead. This is a bounded current-page review, not an exhaustive claim about all past or undiscovered GOG campaigns.

## Why FreeToKeep shows more offers

At **2026-12-04T05:36:55.564Z**, the [FreeToKeep homepage](https://freetokeep.gg/) showed **17 live offers** but only **16 distinct game cards**, one of which combines Android and iOS. The headline is not a count of eligible PC games across our three stores. Dedicated Steam and Epic pages were not requested by this agent.

| Observed card(s) | Classification | Reason |
| --- | --- | --- |
| Strange Antiquities / Epic | already-covered | Matches the existing local Epic event. Epic official verification belongs to the parallel audit, not this GOG check. |
| Overclocked / GOG | already-covered | Confirmed identity and current giveaway section above. |
| MAFIA HOTEL / Epic | needs-verification | Still only a third-party current listing in this audit. Prior work lacked complete official US/USD evidence. Challenged Epic routes were not retried. |
| Hidden around the World | out-of-scope | Card explicitly says Android and iOS. |
| Don't Touch Mine | out-of-scope | Stove, outside the supported stores. |
| Bloodshed; Warhammer 40,000: Space Marine: Master Crafted Edition; Arcadia Fallen; CLeM; Werewolf: The Apocalypse: Earthblood; Radiolight; Jurassic World Evolution 2; WRC Generations; Squirrel with a Gun; Caravan SandWitch; WarBreeds | out-of-scope | All 11 cards are labelled Prime Gaming; subscription eligibility is outside this project. |
| Fallout 76 | out-of-scope | Shown separately as a Steam Free Weekend. |

The future Epic **Mystery Game 1 — Holiday Sale 2026** on 10 December is already represented locally as an unidentified reveal, not as a claimable game. Future **ABRISS**, **The Coma 2B**, **Unrailed!** and **Construction Simulator 3** are Prime offers even where the redemption store is Epic or GOG. Paid bundle advertisements are not giveaway candidates.

No new eligible GOG candidate emerged from the two independent aggregators or the current official pages. **Recommended action: no GOG insertion.** Retain MAFIA HOTEL as unverified in the cross-store audit; do not inflate the active game count with the excluded categories.
