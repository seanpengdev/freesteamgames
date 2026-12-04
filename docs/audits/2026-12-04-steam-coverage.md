# Steam free-to-keep coverage audit — 2026-12-04

**Result: no confirmed missing, eligible Steam giveaway in the inspected sources.** This does not establish exhaustive Steam coverage. Research ran around **05:34–05:39 UTC**; individual response times and evidence are in `.sites-runtime/coverage/user-audit-steam-20261204.json` and the adjacent files sharing that prefix.

Scope: a previously paid, complete PC base game, temporarily free to claim directly on the **US Steam store**, with a permanent license. Free weekends, DLC, permanently free games, free-to-paid transitions, keys, points, subscriptions and mobile offers are excluded. No shared catalogue, candidate queue, D1 state or public verification time was changed. No account, purchase or claim action was used.

## Sources inspected

| Source | Observation | Result and limit |
| --- | --- | --- |
| [SteamDB free promotions](https://steamdb.info/upcoming/free/) | Web read between 05:34:13 and 05:34:50 UTC; tool exposed no HTTP status | Current rows and actual View Store destinations inspected. Predictions are not official offer evidence. |
| [GamerPower Steam game feed](https://www.gamerpower.com/api/giveaways?platform=steam&type=game) | HTTP 200, 05:34:51.430 UTC | One entry: Dwarven Realms, an external key requiring points. |
| [FreeToKeep Steam](https://freetokeep.gg/steam) | Ordinary request failed after starting at 05:34:50.357 UTC; no HTTP status | Not treated as an empty listing; no repeated request. |
| [FreeToKeep homepage](https://freetokeep.gg/) | Separate GOG audit's ordinary HTTP 200 capture, 05:36:55.564 UTC | Shared capture reviewed locally: no direct Steam keep card; Fallout 76 appears under Free Weekend. This supplements, rather than replaces, the unavailable Steam-specific page. |
| [IndieGameBundles temporary-free list](https://www.indiegamebundles.com/category/free/temporarily-free/) | HTTP 200, 05:34:52.169 UTC | Three relevant Steam leads assessed below. Its reporting is discovery evidence only. |

## Candidate decisions

`already-covered` and `confirmed-missing` apply to eligible keep offers. Existing trials remain `out-of-scope`, with their catalogue relationship recorded separately.

| Candidate | Decision | Evidence |
| --- | --- | --- |
| Counter-Strike 2 — app **730** | `out-of-scope` | The SteamDB row titled `https://steamdb.info/` actually links to [app 730](https://store.steampowered.com/app/730/?curator_clanid=4777282). Official US HTML and metadata identify Counter-Strike 2 as free-to-play; no temporary keep option or deadline. It is not an unidentified new game. |
| Edge of Memories – Legacy Costume Pack — **3896600** | `out-of-scope` | [US product](https://store.steampowered.com/app/3896600/?cc=US&l=english) has a zero-price keep package ending December 17 at 09:00 UTC, but includes zero base games. [Official metadata](https://store.steampowered.com/api/appdetails?appids=3896600&cc=US&l=english) identifies DLC requiring app 2738170. |
| World of Warships – Starter Pack: Ishizuchi — **844890** | `needs-verification` | The previous [official product](https://store.steampowered.com/app/844890/) read encountered regional unavailability. This audit did not retry the restricted resource, change region or assume an eligible US base-game license from the pack title. |
| EVERYBODY'S GOLF HOT SHOTS — **2730810** | `out-of-scope` | [Official US HTML](https://store.steampowered.com/app/2730810/?cc=US&l=english) gives a `free_weekend` from December 3, 18:00 UTC to December 7, 18:00 UTC. Its ownership purchase still costs $19.99. |
| Across the Obelisk — **1385380** | `out-of-scope` | [Official US HTML](https://store.steampowered.com/app/1385380/?cc=US&l=english) gives the same temporary-play window; ownership remains $6.99. |
| Starship Troopers: Extermination — **1268750** | `out-of-scope` | [Official US HTML](https://store.steampowered.com/app/1268750/?cc=US&l=english) confirms the December 3–7 trial and a $9.89 ownership purchase. Already tracked as a secondary trial. |
| Fallout 76 — **1151340** | `out-of-scope` | Discovery labels it temporary play and the existing catalogue records a trial. This audit's [US request](https://store.steampowered.com/app/1151340/?cc=US&l=english) returned a 302 age-check redirect at 05:36:13.823 UTC and stopped; the saved trial evidence was not renewed. |
| Dwarven Realms | `out-of-scope` | [GamerPower](https://www.gamerpower.com/dwarven-realms-steam-key-giveaway) specifies a Steam key obtained through an Alienware account and 10 ARP. No redemption endpoint was followed. |
| I Missed the Apocalypse — **4901850** | `out-of-scope` | Official product and developer announcement confirm a **free-to-paid transition**, detailed below. |
| Vertical Drop Heroes HD | `out-of-scope` | [November 27 article](https://www.indiegamebundles.com/vertical-drop-heroes-hd-steam-key-is-free-on-fanatical-but-only-while-keys-last/) advertises limited-stock Fanatical Steam keys. This is not direct-store eligibility. |
| Demon Sighting | `out-of-scope` | [November 24 article](https://www.indiegamebundles.com/demon-sighting-is-free-on-steam-claim-it-before-it-disappears-at-the-end-of-november/) refers to removal by the end of November. It is a dated lead, not evidence of a December 4 offer. |
| Call of Juarez Gunslinger — **204450** | `needs-verification` | [SteamDB package 1929633](https://steamdb.info/sub/1929633/) is only a potentially upcoming promotion; SteamDB explicitly describes its app mapping as an inference. The [official US product request](https://store.steampowered.com/app/204450/?cc=US&l=english) returned a 302 age-check redirect at 05:36:14.096 UTC. Stopped without establishing a current license, zero price or deadline. |

## Developer confirmation: I Missed the Apocalypse

The [official US product](https://store.steampowered.com/app/4901850/?cc=US&l=english) returned HTTP 200 at **05:36:25.834 UTC**. It labels the game free-to-play. The same response embeds developer announcement `702159569166532863` in `StoreDefaults.PartnerEventStore`, attached to app `4901850`.

The developer says the game will become paid on **January 12, 2027**, while existing Steam-library owners retain it and its updates. No exact cutover time is published. This establishes retained access for prior claimants, but it is not a discount on an already-paid game. It remains outside the requested scope; the publisher's future EUR price does not establish a current US promotional price. This is a supported candidate for a separate free-before-paid category if the site's scope is expanded later.

## Parser cross-check and next action

Saved official responses for apps **730, 3896600 and 4901850** were replayed through the existing `approveSteamOffer` function with a cache-only fetcher and an in-memory catalogue. Each returned no matching active, time-limited base-game offer. No network request occurred during this replay and the catalogue object remained unchanged. The observed exclusions do not require a parser change.

Summary: **0 already covered eligible keeps, 0 confirmed missing, 2 requiring verification, 10 outside scope**. There is no supported `--approve --category keep` command from this audit. The unresolved entries should not be published on third-party wording alone.
