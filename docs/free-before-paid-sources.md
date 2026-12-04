# I Missed the Apocalypse: free-before-paid evidence

This is a new local editorial check on **December 4, 2026**. The game is currently free, and its developer promises retained access to players who add it before the planned paid transition. It is a **free-before-paid** offer, not a temporary discount on a previously paid game.

The complete responses, exact request times and a suggested catalogue record are in `.sites-runtime/free-before-paid-evidence.json`. This research did not change the shared catalogue or claim the game.

## Official requests

All requests were ordinary, unauthenticated GETs with no cookies or custom headers. Each returned HTTP 200 without a redirect; no access restriction was encountered.

| Source | Response observed at UTC | Purpose |
| --- | --- | --- |
| [US Steam product](https://store.steampowered.com/app/4901850/?cc=US&l=english) | 2026-12-04 05:48:41.365 | Current free entry, product identity, account notice and embedded publisher announcement |
| [US Steam appdetails](https://store.steampowered.com/api/appdetails?appids=4901850&cc=US&l=english) | 2026-12-04 05:48:41.944 | Base-game identity, Windows support, play modes and official media URLs |
| [Free until January 12th, then 4.99 EUR — Steam News](https://store.steampowered.com/news/app/4901850/view/702159569166532863) | 2026-12-04 05:48:42.786 | Direct official announcement URL, matching title and event identity |

## Retention promise and deadline

The product response embeds developer event **702159569166532863**, explicitly attached to app **4901850**, in `StoreDefaults.PartnerEventStore`. Its announcement ID is **702159569166532864**. The post is signed by Niklas of Bork One Studios; the product metadata also identifies Bork One as developer and publisher. The direct Steam News endpoint returned the matching headline and event ID.

The publisher says the game changes from free to paid on **January 12, 2027**. Players who already have it in their Steam library retain the game and its updates; others are invited to add it before that date. **No exact hour or timezone is supplied.** The post's publication/update timestamps are not offer deadlines.

Record `endDate: "2027-01-12"` with `deadlineTimezone: "unannounced"`, and display **Before January 12**. Do not convert it into a claim window lasting through that entire day, or infer a Pacific cutoff. The future EUR price mentioned by the developer does not establish a previous selling price or future USD price; neither belongs in the proposed record.

## Current entry and access limits

The US page identifies app/id **4901850**, `success: 1`, `visible: 1`, `is_free: 1`, no country restriction and no `free_weekend`. It displays a free-to-play entry with a **Play Game** button opening Steam via `steam://run/4901850`. No subscription purchase or external-key redemption is part of this observed entry.

The proposed instruction is to open the official page, select Play Game, follow Steam's prompts and confirm the game is in the Steam library before the transition. The publisher's promise is based on library ownership. It does **not** state an installation requirement, and this check did not perform a claim or installation. Do not describe a nonexistent Add to Library button or promise that installation is unnecessary.

The page explicitly lists a third-party account requirement for **Bork One**. The API agrees through `ext_user_account_notice`. Preserve this notice; do not invent registration or account-linking steps. It is distinct from a paid subscription or external Steam key.

## Game identity, facts and description

The API returns `success: true`, `steam_appid: 4901850`, `type: "game"`, `is_free: true`, and no `fullgame` parent. Together with the developer describing the completed original game, this supports a full base-game listing rather than DLC or a demo of its sequel.

Supported facts from this specific Steam version:

- `platforms.windows: true`; Mac and Linux are false. Show Windows only.
- Explicit categories: Single-player, Co-op and Online Co-op. The generic Multi-player category is not used to infer additional modes or a player count.
- Third-party account notice: Bork One.

Original suggested summary: **Build a robot-run stronghold after aliens seize control of humanity. Gather resources and research defenses during the day, then repel escalating night attacks before taking the fight to a distant fortress.** This follows the official description's construction, automation, escalating defense and endgame premise; it does not claim firsthand play.

## Official artwork

The metadata directly supplies these URLs. No image binary was downloaded or inspected in this check.

- [Header image](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/4901850/ec19c90ea04af18bc4ed132bd6d170bb61fa70db/header.jpg?t=1794864107)
- [First screenshot, full size](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/4901850/88cbaa0dc13c4878a286d9133edfcd694d34d07e/ss_88cbaa0dc13c4878a286d9133edfcd694d34d07e.1920x1080.jpg?t=1794864107)
- [Matching screenshot thumbnail](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/4901850/88cbaa0dc13c4878a286d9133edfcd694d34d07e/ss_88cbaa0dc13c4878a286d9133edfcd694d34d07e.600x338.jpg?t=1794864107)

## Suggested record boundary

The ignored evidence file contains the complete `suggestedRecord`, including `category: "keep"`, `offerType: "free-before-paid"`, `verificationMethod: "publisher"`, `end: null` and the date-only deadline above. Its `verifiedAt` is this round's last successful official observation, **2026-12-04T05:48:42.786Z**. Platform/mode facts retain their own metadata observation time, **05:48:41.944Z**.

The proposed start is the first observation in this new check, labeled `startEvidence: "first-verified"`; it is not an assertion about when the game originally became free. The absence of a temporary `is_free_to_keep` purchase option is expected for this distinct offer type. Retained access is supported by the dated publisher promise and should continue to follow the site's publisher-review policy.

## Local implementation

The reviewed record was added to `data/catalog.json` as `steam-4901850-free-before-paid-2026-12-04`, at `/game/i-missed-the-apocalypse/`. Its public type is **Free before paid**, with **Goes paid Jan 12, 2027 · Time unannounced** and instructions to confirm library ownership **before January 12**. The Bork One notice is described as Steam's account requirement for the game; this research did not establish a separate account-registration step for claiming. The detailed instructions do not promise that cancelling an installation grants ownership.

The page uses the observed official header/screenshot URLs; Chrome successfully decoded the full screenshot at 1920 × 1080. No previous price or future USD price was added. The catalogue-wide and three store verification times, other campaigns, candidate queue and existing historical evidence remain unchanged. Publisher evidence still expires after 24 hours and cannot be renewed by an ordinary F2P discovery check. The preview's empty catalogue table uses the rebuilt seed without a catalogue database write; existing populated databases require a separate scoped merge when authorized.
