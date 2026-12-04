# Iteration log

This log records the reason, scope, and validation for local development iterations. Dates use Asia/Shanghai. Git history contains the corresponding commits.

## Working agreement

- Focus on normally paid PC games temporarily free to claim and keep on Steam, Epic Games Store, and GOG.
- Keep the approved heading `FREE GAME TO KEEP` and shared introduction across store tabs.
- Work locally, validate changes, and create focused Git commits. Do not push or deploy until the owner explicitly says OK.
- Treat other aggregators as discovery sources. Verify eligibility, price, and deadlines using the official store or publisher before presenting an offer as claimable.
- Do not imply full-store coverage, a complete historical archive, first-hand play experience, or notifications that are not actually configured.

## 2026-12-03 · 01 · Consolidate the approved interface changes

**Reason:** The owner asked for a consistent multi-store introduction, fewer secondary controls, local-time display without a visible timezone notice, and useful claim instructions on game details.

**Changes:**

- Use the fixed `FREE GAME TO KEEP` heading on all store tabs and the approved introduction: “Find free games and giveaways on Steam, the Epic Games Store, and GOG. Claim a normally paid game before its offer ends, and it’s yours to keep.”
- Keep separate SEO descriptions for the homepage and three store pages.
- Remove the US-storefront navigation label, Calendar controls, and the local-time explanatory line. Existing calendar URLs remain compatible.
- Show exact deadlines in the visitor’s local time, preserve years in historical dates, and keep the full timezone in accessible labels and hover text. Dates without a known hour remain dates.
- Put three-step, store-specific claim instructions on verified active giveaway details. Include GOG’s banner and marketing-consent instructions there. Hide instructions when the associated offer expires.

**Validation:** 43 existing tests passed; `npm run build` and `git diff --check` passed. Browser checks covered 1440/768/390px detail layouts, the four store tabs, archive, Shanghai/New York time conversion, and independent expiry of multiple store offers. No page errors or horizontal overflow were found.

**Commit message:** `Polish giveaway copy, local times and claim instructions`

## 2026-12-03 · 02 · Make source failures and stale checks observable

**Reason:** The site already refreshed each store independently, but discarded the error history and did not expose per-store health through its private status response. A working page alone could not show whether discovery had stopped updating.

**Changes:**

- Persist consecutive failures, first failure time, and bounded diagnostics for each source; clear them after a successful check without changing the last known good offers on failures.
- Add authenticated health details to `/ops/status` and a dedicated `/ops/health` endpoint. Return 503 for an unhealthy source or unavailable database, and never use the seed catalogue to disguise an operational failure.
- Apply a three-hour operator freshness threshold independently from the existing 24-hour public offer-verification window. Reject future/invalid timestamps as proof of health.
- Keep diagnostics out of the public catalogue API. Emit one compact scheduled-refresh log after a saved update, without raw error content.
- Configure Cloudflare observability with request invocation logs disabled and query strings redacted. This remains local until deployment.

**Validation:** 13 health/catalog/HTTP tests passed, including consecutive failures and recovery, stale boundaries, legacy records, unauthorized requests, unavailable D1, diagnostic privacy, and duplicate cron execution. Wrangler options were checked against the installed schema. `git diff --check` passed.

**Limit:** No external notification service is configured. A missed cron run needs a monitor polling the authenticated health endpoint; it cannot generate its own failure log. Historical failure counts are not reconstructed.

**Commit message:** `Track per-store refresh health and private failure diagnostics`

## 2026-12-03 · 03 · Audit Epic giveaways missing from the featured feed

**Evidence:** The official [MAFIA HOTEL product page](https://store.epicgames.com/en-US/p/mafia-hotel-eaea4c) displayed a base-game free offer absent from the official featured-promotions feed. GamerPower listed the game but reported a different deadline. Official page requests from the refresh runtime returned a security challenge, so adding an unverified third-party event to the public catalogue would not be a reliable fix.

**Changes:**

- Add `npm run audit:coverage`, an independent read-only Epic discovery audit. Compare GamerPower PC game leads with the official featured feed and a fresh US catalogue snapshot.
- Resolve only allowlisted redirect headers into official Epic product URLs. Do not follow redirect chains, fetch arbitrary destinations, or publish candidates.
- Keep third-party deadline text explicitly unverified, retain partial results on failures, and bound request concurrency, timeouts, and candidate count.
- Print JSON by default. Optional report output creates a new file without overwriting the source catalogue or publishing directories.

**Validation:** Six discovery/CLI tests passed, covering missed leads, unsafe redirects, stale/withdrawn catalogue records, source failures, work limits, and argument validation. A real read-only audit at 22:36:57 Asia/Shanghai found two leads: Bread and Fred was covered by both sources; MAFIA HOTEL required official verification. No source or redirect errors occurred and no catalogue/database data changed.

**Limit:** The tool identifies coverage gaps; it does not yet automatically verify off-feed Epic prices and deadlines. No claim button is created from a discovery lead.

**Commit message:** `Add read-only Epic giveaway coverage audits`

## 2026-12-03 · 04 · Give old game pages useful next steps and accurate search metadata

**Research:** [GamerPower’s expired Dead Age 2 page](https://www.gamerpower.com/dead-age-2-gog-giveaway) retains an expired label and other-game links. [FreeToKeep’s Bread & Fred page](https://freetokeep.gg/game/bread-and-fred) retains a stable game page with availability and history. These are structural references, not verification of a current offer. The expected benefit of recommending live games on old pages is a product hypothesis; conversion data has not established it yet.

**Changes:**

- When a game has no currently claimable keep offer, show up to three verified free-to-keep alternatives, preferring the same store and then the nearest deadline. Exclude the current game, duplicates, trials, future offers, stale checks, unsafe links, and withdrawn offers.
- Preserve the return-to-current-giveaways link when no alternatives qualify. Recommendation claim buttons share the existing expiry behavior.
- Give active, announced, awaiting-check, ended, and unverified-announcement pages distinct accurate titles and descriptions. A historical giveaway no longer makes a current trial sound like a permanent license. Permanent game URLs remain unchanged.
- Show original, source-based “Why play it” notes separately from the store synopsis. Add notes for Bread and Fred, Strange Antiquities, and Overclocked; avoid claiming hands-on play experience or carrying time-limited claim instructions into old editorial notes.
- Explain that offer history covers the promotions tracked by Dropweek, not every past promotion.

**Editorial sources reviewed:** [Bread & Fred on Epic](https://store.epicgames.com/en-US/p/bread-and-fred-1db362) for cooperative climbing and shared movement; [Strange Antiquities on Epic](https://store.epicgames.com/en-US/p/strange-antiquities-e37660) for solo deduction, reference books, and item choices; [Overclocked on GOG](https://www.gog.com/en/game/overclocked_a_history_of_violence) for point-and-click investigation and the six-character narrative. These notes describe gameplay and do not establish promotional availability.

**Validation:** Full suite: 57 tests passed. Build and diff checks passed. Browser inspection covered 1440/768/390px expired-page layouts, loaded recommendation artwork, three editorial detail pages, and removal of a recommendation’s claim button at expiry. All 15 current local sitemap URLs returned 200 with one H1; HTTPS canonical output was checked separately because localhost uses HTTP. No page errors or horizontal overflow were found.

**Commit message:** `Improve expired game discovery and state-aware page metadata`

## 2026-12-03 · 05 · Keep database fallback visibly degraded

**Defect found during review:** If D1 could not be read, the public page fell back to the bundled catalogue and set a global failure flag. Its per-store seed flags still said successful, and the homepage checks those individual flags first. A recent seed could therefore display without the source-warning line even though storage was unavailable.

**Change:** Mark each fallback store unsuccessful while preserving the original evidence timestamps and saved offer records. Do not mutate the shared seed, invent a new check, or change the existing 24-hour claim policy.

**Validation:** A regression test exercises the fallback, verifies all three source warnings in rendered HTML, checks unchanged evidence dates, and confirms a subsequent normal empty-state read still gets an intact seed. The test and diff check passed.

**Commit message:** `Show degraded source status when catalogue storage is unavailable`

## 2026-12-03 · 06 · Explain verification and measure useful navigation

**Reason:** Readers need a clear explanation of why an offer qualifies, what the site covers, and how dates and history are handled. Aggregate site-wide click totals could not show whether a store page or an expired game’s alternatives actually helped visitors find a game.

**Changes:**

- Add `/how-we-verify/`, linked from the footer and history notes, with original explanations of base-game giveaways, trials, source coverage, US eligibility, hourly checks, verification freshness, and incomplete historical records. Link to the relevant official Steam/Epic explanations and GamerPower API attribution.
- Serve the guide without a database dependency, include it in the sitemap, and normalize its URL. Preserve the owner-approved homepage headings and copy.
- Extend anonymous daily counters with source page and target store/game dimensions. Derive target identity from a real catalogue offer instead of trusting arbitrary client labels.
- Respect DNT/GPC on client and server, reject oversized/invalid signals, omit query strings and identifying data, and keep old cached clients compatible.
- Add an idempotent D1/SQLite migration and a private 30-day/top-100 report. Missing new tables do not break historical totals, health checks, or the existing status response.

**Validation:** Full suite: 67 tests passed; build and diff checks passed. Browser checks covered the guide at 1440/768/390px, its footer links, and absence of unnecessary timed reloads. A local click from Asleep’s expired page to Bread and Fred produced the correct source-page/target-game aggregate; no external store navigation or claim was performed. A query parameter was excluded, and GPC prevented the browser from sending signals. Existing local catalogue data remained intact after the migration.

**Interpretation:** Counts represent page views and store-link clicks, not unique visitors or successful claims. Production reporting and migrations will become active only after the owner-authorized deployment.

**Commit message:** `Add verification guide and anonymous giveaway analytics`

## 2026-12-03 · 07 · Add useful sharing previews and complete game breadcrumbs

**Basis:** The [Open Graph protocol](https://ogp.me/) defines representative images and image descriptions for shared pages. [Google's breadcrumb documentation](https://developers.google.com/search/docs/appearance/structured-data/breadcrumb) explains how a visible hierarchy can support navigation and structured data. Neither guarantees a particular search appearance or social-platform cache result.

**Changes:**

- Add a 1200 × 630 brand preview for home, store, archive, and verification pages; use valid official game artwork on detail pages, with the brand image as the sharing fallback.
- Supply Open Graph and Twitter image, title, description, and alternative text. Include dimensions only for the known-size brand asset.
- Complete visible game breadcrumbs and matching `BreadcrumbList` data. Add the actual game URL and available artwork to `VideoGame`, without invented offers or ratings.
- Separate raw validated media URLs from HTML escaping so JSON-LD preserves URL query parameters correctly. Keep the existing official image-host allowlist.
- Keep an editable local source in `scripts/social-preview.html`; the bundled PNG requires no external image-generation or rendering service.

**Validation:** Full suite: 72 tests passed; build and diff checks passed. Browser checks at 1440px and 390px confirmed complete breadcrumbs, no horizontal overflow, and no page errors. All 16 sitemap pages returned 200 with one H1, and all four current-offer pages retained the approved heading. The preview endpoint returned `image/png` with 1200 × 630 dimensions. Tests checked HTTPS metadata and structured data separately from the HTTP local preview. External social previews and Google indexing have not been verified on a deployed site.

**Commit message:** `Add social previews and game breadcrumb metadata`

## 2026-12-03 · 08 · Preserve successful Steam checks during partial failures

**Reproduced defect:** A tracked Steam giveaway could lose its free license on the official store while an unrelated GamerPower request returned 503. The refresh generated the correct `unconfirmedAt`, then discarded it twice: once in the Steam refresh and again in the multi-store merger. The homepage could continue displaying the old Claim button until the old evidence expired.

**Changes:**

- Keep successful official rechecks of existing Steam games, including withdrawal of a previously verified license, even if discovery or another game check fails.
- Preserve the original evidence for each game whose own store page or required metadata cannot be checked. Failed checks neither renew verification nor imply withdrawal.
- Keep store-wide failure diagnostics and the previous complete-check timestamp. Existing games can have newer individual evidence while the source remains visibly degraded.
- Preserve the separate publication policy: a partial Steam pass keeps newly verified games in the candidate queue instead of automatically publishing them.

**Validation:** Full suite: 75 tests passed; build and diff checks passed. Regression coverage reproduces simultaneous discovery failure, official withdrawal, successful renewal, and failed individual checks, including the rendered Claim state. Recovery preserves campaign IDs and clears failure diagnostics. The scheduled Worker test confirms individual evidence updates survive persistence while the source reports failure. No live catalogue records or production state were changed for this test.

**Commit message:** `Preserve verified Steam updates during partial source failures`

## 2026-12-03 · 09 · Help visitors recover from missing pages

**Observed problem:** Unknown page and game URLs returned plain text with no navigation. [Google's HTTP status guidance](https://developers.google.com/crawling/docs/troubleshooting/http-status-codes) also distinguishes real missing pages from successful responses; a recovery design must preserve the correct status.

**Changes:**

- Render branded missing-page and missing-game messages with the existing navigation, footer, current-giveaway link and archive link.
- Keep HTTP 404 for GET and HEAD, add noindex, and omit canonical/game structured data. Do not redirect unknown games to unrelated pages or treat expired known games as missing.
- Serve ordinary missing pages without a database lookup. Preserve the existing machine-readable or plain-text error behavior of APIs, feeds, calendars and missing assets.

**Validation:** Full suite: 79 tests passed; build and diff checks passed. Regression tests cover database failure, GET/HEAD behavior, continued 200 responses for expired known games, and unchanged non-page errors. Browser inspection at 1440px and 390px confirmed readable layout, no overflow or page errors, working recovery to the current list, and no analytics signals from the missing page.

**Commit message:** `Add helpful recovery pages for missing game links`

## 2026-12-03 · 10 · Distinguish missing Epic price evidence from a withdrawn giveaway

**Reproduced defect:** An otherwise eligible current Epic PC base-game giveaway with missing price fields was silently discarded. The merger treated the feed as a successful empty result, marked the earlier offer unconfirmed, and incorrectly reported a healthy source.

**Changes:**

- Treat missing or malformed necessary price evidence as a source failure when a qualifying current full-discount window exists.
- Keep earlier evidence unchanged on that failure; do not invent a withdrawal or advance verification time. The existing 24-hour eligibility limit still applies.
- Continue filtering explicit contrary evidence such as a positive current price, a zero regular price, a non-USD quote or a voucher requirement. Keep unrelated/expired/non-giveaway feed items from causing errors.
- Preserve the distinction between future announcements and active offers that require a fresh free-price check.

**Validation:** 16 Epic, catalogue and discovery tests passed; build and diff checks passed. A paired regression demonstrates that missing prices preserve earlier evidence, a confirmed paid price withdraws the offer, and a later confirmed free price restores the same campaign. A single read-only request to the official feed succeeded with two records: Bread and Fred (current, ending December 3 at 16:00 UTC) and Strange Antiquities (announced, ending December 10 at 16:00 UTC). No catalogue file or database was changed by the live check.

**Commit message:** `Distinguish missing Epic price evidence from withdrawn offers`

## 2026-12-03 · 11 · Keep the selected store when browsing giveaway history

**Observed problem:** Every store page's “View archive” link opened the all-store giveaway archive. Visitors could not continue looking up a particular store's complete tracked history. The [FreeToKeep Steam](https://freetokeep.gg/steam) and [GOG](https://freetokeep.gg/gog) pages were reviewed as store-specific history references. [Google's link guidance](https://developers.google.com/search/docs/crawling-indexing/links-crawlable) supports clear navigation context; no ranking increase is implied by this change.

**Changes:**

- Preserve `store` when moving from a store's recent offers into the archive.
- Add one row of store filters. Switching store retains the offer type, and switching type retains the store, including trial and announcement sections.
- Make empty results identify the selected store and provide a working all-store history link. Keep archive search scoped to the selected records.
- Safely normalize unknown store values to all stores. Keep one `/archive/` canonical and exclude parameter combinations from the sitemap; do not create extra keyword landing pages.

**Validation:** Full suite: 87 tests passed; build and diff checks passed. Tests cover three stores × three offer types, recovery links, invalid parameters, Worker routing, redirects, canonical and sitemap behavior. Desktop/mobile browser checks at 1440px and 390px confirmed the store-page entry, both filter directions, search filtering, empty-result recovery, no horizontal overflow and no page errors. The approved current-offer heading and introduction are unchanged.

**Commit message:** `Preserve store context when browsing giveaway archives`

## 2026-12-03 · 12 · Add auditable local reviews for Epic offers outside the featured feed

**Research update:** At 15:25:25 UTC, the [MAFIA HOTEL official product page](https://store.epicgames.com/en-US/p/mafia-hotel-eaea4c) showed a complete Windows base game discounted from ¥190 to free, ending December 7 at 06:13 UTC. The English URL was not proof of US pricing: it resolved to a language-selected page showing a different currency. The [Epic FAQ](https://www.epicgames.com/site/epic-games-store-faq?lang=en-US) distinguishes digital licenses from trials and confirms regional pricing. A read-only US featured-feed check at 15:26:08 UTC contained 14 products and omitted this game. US/USD evidence remains missing, so MAFIA HOTEL stays a discovery candidate and was not imported. No blocked product/GraphQL request was retried or bypassed.

**Reason:** The coverage audit can identify omissions, but directly inserting an independently reviewed offer would have caused the next successful featured-feed refresh to mark it withdrawn. File catalogues and the running local database also needed an explicit synchronization path.

**Changes:**

- Add `npm run review:epic` with a preview by default, explicit local application, saved-audit retry, and optional explicit SQLite synchronization. The command validates an operator's dated observation; it does not claim to fetch or independently verify a store page.
- Require complete US/USD, paid base-game, desktop, permanent-license, zero-price and unconditional-claim attestations, a real reviewer/tool label, source evidence, and an exact official deadline with timezone evidence. Reject stale/future observations and incomplete or ambiguous input.
- Save a complete write-once audit before atomically replacing the file catalogue, under the same lock as automatic refresh. Keep detailed evidence outside public event records. A withdrawal retains the prior free-price verification time.
- Keep independent reviews separate from featured-feed omissions. Never renew them during an unrelated cron; existing 24-hour claim eligibility still applies. A later unambiguous official promotion can take over while preserving the campaign ID, game URL and audit association.
- Share the established game URL across later independent campaigns without copying earlier claim evidence. Reject conflicting identities as an Epic-only source failure, allowing Steam/GOG results to remain usable.
- Merge a review into the latest local SQLite snapshot inside a transaction, preserving existing unrelated offers, source checks, candidates and counters. Initialize only an existing empty app schema, retaining original source timestamps. Reject old audit evidence on the first database import; report file/DB partial application without silently rolling back newer data.
- Label independent checks accurately on detail pages and describe them in the verification guide. Preserve the approved home copy and design.

**Validation:** Full suite: 109 tests passed; build and diff checks passed. New coverage includes identity continuity, official takeover, expiry, withdrawal/reverification, stale replay, audit collisions, shared locking, bounded local input, partial failures/retries, latest-database preservation, and fresh-preview initialization. Desktop/mobile checks at 1440px and 390px used an intercepted browser fixture (never stored as a real giveaway) to verify the source label, claim instructions, 24-hour boundary and layout. No real review, catalogue record or running database record was published; the public source data remains unchanged.

**Limit:** This is a local editorial workflow, not an additional automatic source or remote D1 publishing endpoint. The source assertions still require actual official evidence; format validation cannot establish their truth. Production import remains separate from a future owner-authorized deployment.

**Commit message:** `Add audited local reviews for off-feed Epic giveaways`

## 2026-12-03 · 13 · Keep keyboard and visual order aligned on narrow screens

**Reproduced problem:** At 320px, a mobile-only CSS override put the featured game's title and actions above its artwork while the image link still came first in the document. Tabbing from RSS entered the lower image and scrolled down, then the next Tab jumped back up to the title by roughly 385px.

**Change:** Remove the narrow-screen grid-row reversal and update the stylesheet version. Keep the same artwork, controls and overall design while matching visual and document order.

**Validation:** A real 320 × 640 Chrome keyboard pass used the updated stylesheet: image → title → Claim → details progressed down the page without reversing scroll. No horizontal overflow or clipped focus indicators were found. The broader read-only audit also confirmed the skip link, useful link labels, long-title wrapping, and working non-JavaScript navigation/claim links. The check blocked analytics signals and made no database changes.

**Commit message:** `Keep narrow-screen giveaway focus order consistent`

## 2026-12-04 · 14 · Add useful game facts for each store version

**Research:** FreeToKeep's [Bread and Fred](https://freetokeep.gg/game/bread-and-fred) and [Overclocked](https://freetokeep.gg/game/overclocked-a-history-of-violence) pages present game modes alongside the giveaway. Search-index copies were used as structural references, not current eligibility evidence. The [GamerPower Bread and Fred page](https://www.gamerpower.com/bread-and-fred-epic-games-giveaway) emphasizes cooperative play. These references suggested a useful detail-page improvement without expanding the homepage controls.

**Official evidence:** The [Epic Bread and Fred](https://store.epicgames.com/en-US/p/bread-and-fred-1db362), [Epic Strange Antiquities](https://store.epicgames.com/en-US/p/strange-antiquities-e37660), and [GOG Overclocked](https://www.gog.com/en/game/overclocked_a_history_of_violence) pages support the reviewed Windows and game-mode facts. Steam editions of Bread and Fred and Strange Antiquities also list macOS, which must not be copied to the Epic editions. [Steam Remote Play](https://partner.steamgames.com/doc/features/remoteplay) is not evidence of another store version's native online support. Arkheron's [Steam page](https://store.steampowered.com/app/3333850/) and [publisher site](https://www.arkheron.com/en_US/) support its three-person squads, item abilities and Tower setting.

**Changes:**

- Add compact operating-system and play-mode information within About, grouped by store version and linked to its official product page. Omit unknown fields rather than inferring support.
- Capture explicit Steam and GOG metadata during their existing source checks. Epic editorial reviews capture the platforms actually reviewed. Game-fact observation dates remain separate from free-offer verification dates.
- Provide reviewed profiles for three legacy products without a facts field. Explicit empty or invalid captures suppress those profiles; successful checks can clear unavailable facts, while request failures preserve earlier evidence.
- Merge stable product IDs and official URL aliases across historical campaigns. Renamed URLs and URL-to-namespace migrations no longer duplicate a version or resurrect cleared facts. A new promotion that did not read game metadata can retain earlier descriptive facts without renewing their observation date or affecting claim eligibility.
- Replace Arkheron's promotional Friend Pass synopsis with evergreen gameplay copy in the visible page, recommendation fallback and structured description. Active publisher trials expose their existing official instructions beside Play; expiry removes both actions while retaining the historical source.
- Isolate the archive empty-state HTTP fixture from live seed migration and use a fixed test clock. The real Epic cutoff exposed this test dependence; production archive behavior was already correct.

**Validation:** Full suite: 132 tests passed; build and diff checks passed. Real local pages were checked in Chrome at 1440px, 390px and 320px for the three reviewed games and Arkheron: official links, one facts block per version, correct Windows information, no page errors and no horizontal overflow. Desktop/mobile screenshots were inspected. A browser-only trial fixture confirmed that both Play and Trial instructions disappear after the precise deadline while the history source remains. A 320px keyboard pass confirmed the previous iteration's forward image → title → Claim → details order in the rebuilt bundle. Browser checks blocked analytics and stored no fixture offers.

**Boundary:** Game facts describe a specific store edition; they do not verify current giveaway availability or promise controller, network or cross-play support. No catalogue or database source observations were renewed in this commit. No search-ranking outcome is claimed.

**Commit message:** `Add store-specific game facts and evergreen descriptions`

## 2026-12-04 · 15 · Verify the Epic weekly rotation against live sources

**Observed update:** A real local three-store refresh at **2026-12-03 16:09:52.629 UTC** succeeded after Epic's 16:00 UTC transition. The official US promotions feed now verifies [Strange Antiquities](https://store.epicgames.com/en-US/p/strange-antiquities-e37660) as a current zero-price offer, ending December 10 at 16:00 UTC. Its existing campaign ID, dates and game URL remain unchanged; only fresh evidence removes the announcement-only state. Bread and Fred's ended record is retained unchanged.

**Local changes:**

- Save the actual successful source checks and normal health diagnostics. The current free-to-keep list contains Strange Antiquities on Epic and [Overclocked](https://www.gog.com/en/game/overclocked_a_history_of_violence) on GOG, ordered by deadline.
- Capture live Steam platform/play-mode evidence for the already tracked Fallout 76 trial and GOG facts for Overclocked using the previous iteration's implementation.
- Preserve all ten recorded campaigns and every existing game URL. Arkheron's publisher-only verification time remains unchanged; it is not renewed by an unrelated Steam check. No new candidate or editorial review was published.

**Validation:** Full suite remains 132/132; build and diff checks passed. An independent offline review confirmed matching homepage, store-filter, RSS and archive classifications. Rebuilt local pages passed Chrome checks at 1440px and 390px: exactly two current claim actions, Strange Antiquities' active detail title and action, Bread and Fred's ended state and history, no page errors or horizontal overflow. The RSS includes both current games and excludes the ended one; all 16 sitemap pages return 200 with one H1. Screenshots were inspected, and analytics requests were blocked.

**Scope:** Only the local file catalogue changed. The current preview has no stored catalogue row and therefore uses the rebuilt seed; the SQLite database was not overwritten. No Cloudflare D1 update, Git push or deployment was performed. These availability observations describe the stated check time, not a future guarantee.

**Commit message:** `Refresh verified giveaways after the Epic weekly rotation`

## 2026-12-04 · 16 · Reduce GOG cover downloads with official responsive images

**Measured problem:** Overclocked's original 1600 × 740 PNG downloaded **1,621,948 bytes**, including on a 390px phone where the featured image is only about 356px wide. A cold Chrome check at DPR 2, 150ms latency and 200KiB/s measured approximately 10.17s LCP on the homepage and 8.88s on its detail page; text appeared much earlier. Existing image space reservation worked, and the roughly 59KB of local fonts did not justify a separate change.

**Sources checked:** The [official GOG product page](https://www.gog.com/en/game/overclocked_a_history_of_violence) publishes JPEG picture variants for the same cover hash. The actual 450, 639, 855 and 1710 URLs all returned 200, with decoded dimensions matching their width descriptors. Their bodies measured 16,842, 29,950, **49,300** and **93,116** bytes respectively. GOG API logo images were also checked, but their 100px/200px widths were unsuitable for large cards. [MDN's image reference](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/img) informed the `srcset`/`sizes` implementation.

**Changes:**

- Use GOG's official size variants for original 64-character cover hashes on the exact supported CDN host. Apply this to home/related cards, detail artwork and history thumbnails; retain other validated URLs as supplied.
- Give full cards 855px/1710px choices and thumbnails the smaller choices. Desktop visual inspection showed that `object-fit: cover` can enlarge a source beyond the visible column width, so full cards retain an 855px minimum to prevent a soft image.
- Preserve image priority, lazy loading, existing layout, catalogue provenance and original sharing metadata. The change works with existing stored catalogue rows and does not need a source refresh or local image copies.

**Validation:** All 136 tests passed; build and diff checks passed. Rebuilt Chrome checks covered 390px at DPR 1/2/3 and 1440px at DPR 1/2. Browsers selected 855px or 1710px correctly, made one cover request per page, and never downloaded the original PNG for visible artwork. A browser-only archive fixture selected the 450px thumbnail. Final cold DPR 2 throttled samples measured about 1.54s homepage LCP and 1.20s detail LCP, with CLS below 0.01 and no page errors or horizontal overflow. Desktop/mobile artwork screenshots were inspected. At phone DPR 2 the cover payload fell by about **97%**. Timing results are local controlled samples, not production field metrics or a guaranteed speed for every visitor.

**Cache audit:** Dynamic content and feeds already use `no-store`, and known offer/verification boundaries refresh an open visit. No cache change was needed in this round. Browser checks blocked analytics and did not change the database.

**Commit message:** `Serve responsive GOG covers from official image variants`

## 2026-12-04 · 17 · Reconcile live competitor coverage and detail-page states

**Live comparison, 2026-12-03 16:25:55–16:27:47 UTC:** The [FreeToKeep Steam](https://freetokeep.gg/steam) page showed no current offers. Its [Epic page](https://freetokeep.gg/epic) listed Strange Antiquities, MAFIA HOTEL and two mobile-platform offers for Hidden Around the World. Its [GOG page](https://freetokeep.gg/gog) listed Overclocked. These were ordinary live HTML responses rather than search-index snapshots. GamerPower's live Steam/Epic/GOG feeds provided no additional matching, confirmed PC store giveaway.

**Decisions and remaining evidence gaps:**

- Strange Antiquities and Overclocked are already present with official evidence. The observed comparison does not justify adding another verified game or changing the displayed deadlines.
- [Hidden Around the World](https://freetokeep.gg/game/hidden-around-the-world) was listed specifically for Android and iOS. These offers are outside the site's PC scope; two platform offers do not represent two missing PC games.
- [Dwarven Realms](https://www.gamerpower.com/dwarven-realms-steam-key-giveaway) was described by the third party as an Alienware account/10 ARP key redemption, with no stated deadline. It is outside direct store-claim coverage. Remaining key stock was not independently verified.
- [MAFIA HOTEL](https://freetokeep.gg/game/mafia-hotel) remains an unresolved US eligibility lead. This round did not renew the earlier JPY observation, retry blocked Epic requests, or publish the game. GamerPower's timezone-free 23:59 dates remain discovery text and do not replace exact official deadlines.

**Detail-page audit:** Independent offline fixtures checked simultaneous cross-store giveaways and trials, one store ending while another remains active, upcoming and stale evidence, all-stale records, and three campaigns of one product crossing their boundaries. Active giveaway actions and metadata remain consistent; trials do not outrank an active free-to-keep offer. Announcements do not become claimable without verification, expired unverified announcements retain that distinction, canonicals stay stable, and visible/structured breadcrumbs agree. Store-specific compatibility facts remain separate.

**Outcome:** No new publishable candidate or reproducible metadata defect was found in this bounded check. The public catalogue and UI were left unchanged. This is a dated comparison of the inspected sources, not proof that every promotion on the internet has been discovered.

**Commit message:** `Record live giveaway coverage and metadata audit`

## 2026-12-04 · 18 · Run regression tests and builds on future repository changes

**Gap:** The repository had no CI workflow. Local checks were passing, but a future pull request or push could run the Cloudflare build without automatically exercising offer classification, metadata, source-failure handling or the local review workflow.

**Changes:** Add a `Verify` GitHub Actions workflow for pull requests, `main` pushes and manual dispatch. Use Node 24 from `.nvmrc`, install the committed lockfile, run the existing test suite, then build. Give the job a ten-minute limit and read-only repository permissions. Pin the official [checkout v7.0.1](https://github.com/actions/checkout/tree/3d3c42e5aac5ba805825da76410c181273ba90b1) and [setup-node v7.2.0](https://github.com/actions/setup-node/tree/8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce) actions to their verified tag commits; their action manifests and supported inputs were checked. [Node's release information](https://nodejs.org/en/about/previous-releases) confirms Node 24 remains an LTS line.

**Validation:** Exported the committed application into a fresh temporary directory and ran the exact install/test/build sequence with Node 24.15.0. All 83 dependencies installed from the lockfile, all 136 tests passed, and the Worker build succeeded. YAML parsing, configuration review and diff checks passed. The original working dependencies, local preview and database were not replaced.

**Scope:** This adds verification only. It does not deploy, call maintenance endpoints, refresh live data or run remote migrations. GitHub execution has not occurred because no push is authorized. The README explicitly distinguishes a reported CI check from a deployment gate: Cloudflare's existing dashboard integration is independent, and no remote branch protection or deployment settings were changed.

**Commit message:** `Add Node 24 regression and build verification workflow`

## 2026-12-04 · 19 · Surface manual evidence deadlines independently of source health

**Reproduced gap:** Successful automatic store checks do not renew publisher or independent editorial evidence. Arkheron's saved publisher observation is `2026-12-03T08:27:08Z`; it reaches the existing 24-hour limit at `2026-12-04T08:27:08Z`. A fixture at that exact instant showed all three source-health records healthy while the game correctly became unconfirmed and lost its play action. The status endpoint previously had no list of existing manual records or their review deadlines.

**Changes:**

- Add a read-only `manualReviews` report to authenticated `/ops/status`, keeping automatic-source `/ops/health` behavior separate. The report includes current and upcoming publisher/editorial records, their original verification times, review deadlines, official entry links and game paths.
- Distinguish evidence freshness from the scheduled activity window. `fresh` does not certify that an announcement is live or currently claimable. Expired/invalid evidence, unconfirmed records and invalid store links become actionable reasons.
- Recognize intentional withdrawals using the audited Epic workflow's actual identity/time invariants. Retain the old free-offer verification time, show `withdrawn`, and avoid an unnecessary review deadline. Ended campaigns and automatic-feed takeovers leave the manual report.
- Share the existing verification-window parser through `verificationExpiresAt`, without changing public claim rules. Sort required reviews first, cap the returned list at 100, and preserve total summary counts and an explicit truncation flag.
- Add `npm run audit:reviews` for the local file catalogue, with an optional `--catalog FILE`. Exit 0 means no current review is required, 1 means review is required, and 2 means invalid input/read failure. An explicitly empty file argument is rejected instead of silently auditing the default seed.

**Validation:** All 148 tests passed; build and diff checks passed. Regression coverage uses real editorial verify/withdraw/reverify/feed-takeover outputs, exact freshness boundaries, future announcements, date-only deadlines, malformed evidence, read-only CLI behavior, sorting/truncation, authentication and the unchanged database row. An independent review compared 11 report scenarios with rendered claim states. The rebuilt local homepage and catalogue returned 200 with the existing two giveaways; unauthenticated private endpoints remained 401.

**Actual local audit at 2026-12-03 16:46:58.839 UTC:** One manual record, Arkheron (a trial), was still fresh; no review was currently overdue. Its review deadline was calculated from the original saved observation. The catalogue's bytes and modification time remained identical after running the command. No source request, evidence renewal, database write, external notification, push or deployment occurred.

**Commit message:** `Report manual evidence deadlines without renewing offers`

## 2026-12-04 · 20 · Answer store-specific claiming questions below the offers

**Content need:** Store pages already had separate titles and descriptions but little useful guidance specific to each storefront. Recent coverage reviews exposed practical distinctions: Steam trials do not grant permanent copies, Epic mobile offers do not establish PC eligibility, and a GOG giveaway can have a separate claim entry while its regular product page still shows a price.

**Official evidence:** [Steamworks Free to Keep](https://partner.steamgames.com/doc/marketing/discounts/freetokeep?language=english) and [Free Weekends](https://partner.steamgames.com/doc/marketing/discounts/freeweekends?language=english) distinguish the permanent license from temporary access. [Epic's FAQ](https://www.epicgames.com/site/epic-games-store-faq?lang=en-US) confirms that claimed games remain in the library and directs users to product-specific platform information. [GOG GALAXY](https://www.gog.com/galaxy) is optional; [GOG's download guide](https://support.gog.com/hc/en-us/articles/213148105-How-do-I-download-my-purchased-items) describes browser library downloads. The separate GOG entry explanation is deliberately conditional, based on the previously observed Overclocked promotion, rather than presented as a universal price rule.

**Changes:**

- Add two concise, distinct questions to each of `/steam/`, `/epic/` and `/gog/`, after Recently ended. Answers link to official documentation or the existing verification guide where useful.
- Explain Steam ownership versus Free Weekend access and later installation; Epic ownership, PC scope and announcement checks; GOG claim entries and optional launcher use.
- Use server-rendered native disclosure elements, closed initially, with keyboard focus and readable source links. The content remains available without JavaScript. Preserve the main list, shared H1 and introduction, and leave the all-store homepage without this section.
- Keep existing metadata and structured data. This adds helpful page content in line with [Google's people-first guidance](https://developers.google.com/search/docs/fundamentals/creating-helpful-content); it does not claim a ranking gain or add FAQ rich-result markup.

**Validation:** All 148 existing tests and the build passed. Independent copy review found no conflicts with the official sources or the actual announcement-to-claim transition. Chrome checks passed at 1440px, 768px, 390px and 320px on all three store pages: native Enter/Space and pointer toggles, visible keyboard focus, touch targets of at least 44px, unchanged H1/introduction, valid link schemes, and no horizontal overflow. Three further mobile checks passed with JavaScript disabled. Desktop, tablet and mobile screenshots were inspected. An initial browser run encountered a transient network interruption while loading remote artwork; a complete retry passed with no page or console errors. Analytics requests were blocked during checks.

**Scope:** No catalogue observation, local database or remote resource changed. No push or deployment occurred.

**Commit message:** `Add concise store-specific giveaway claiming guides`

## 2026-12-04 · 21 · Keep open pages aligned with server time and source expiry

**Reproduced defects:** A real Chrome visit at **2026-12-03 17:05:41 UTC**, with the browser clock two hours ahead, requested the homepage six times in less than a second before the test stopped it. The server's next refresh was always one hour ahead of server time and therefore already behind the device clock. Separately, an empty-catalogue HTTP fixture at 12:00 UTC scheduled its next refresh for 13:00 even though the GOG source evidence expired at 12:05. An open page could delay that source warning by 55 minutes.

**Changes:**

- Include the server render time beside the existing next-change metadata. Align both countdowns and refresh decisions to that timestamp plus elapsed browser time, retaining local date formatting.
- Include document/script loading time via navigation response timing. Keep separate wall-clock and monotonic observations for detecting later clock adjustments or browser timers paused during sleep; request a fresh page when they diverge materially. Check restored pages as well as visibility changes.
- Remove old claim/play/instruction links and claim guides while a boundary or clock-change refresh is pending. A reload is requested only once per document.
- Include the visible storefronts' source-evidence expiry in home/store refresh boundaries. Preserve the legacy Steam fallback and avoid adding unrelated source-warning refreshes to game/archive pages. Reuse the strict verification-time parser for evidence deadlines.
- Document the existing 15-second visible-page check interval and the distinction between reloading a page and renewing its source evidence.

**Implementation references:** [MDN performance.now](https://developer.mozilla.org/en-US/docs/Web/API/Performance/now) documents monotonic timing and its operating-system sleep caveat; [responseStart](https://developer.mozilla.org/en-US/docs/Web/API/PerformanceResourceTiming/responseStart) describes first-response timing; [pageshow](https://developer.mozilla.org/en-US/docs/Web/API/Window/pageshow_event) covers restored documents. This is server-relative UI timing, not a claim of exact network clock synchronization.

**Validation:** All 157 tests and the build passed. New regression cases cover initial clock offsets, delayed script execution, later clock adjustments, paused and advancing timers during sleep, restored pages, pending-refresh action removal, missing timing metadata, store scope, legacy source records, exact deadlines, manual evidence expiry, date-only transitions and Pacific DST. Independent review found no additional lifecycle mismatch. Actual Chrome homepage/detail visits passed with clocks 48 hours behind, correct, and 48 hours ahead; each used one document load and preserved its expected claim actions. A clock adjustment during each visit caused one fresh load and then settled. A browser-only short campaign crossed its deadline, reloaded to the ended state, and removed the claim action and guide. The browser check's navigation wait was corrected to await the replacement document before asserting its result. No fixture was stored in the catalogue or database, and analytics were blocked.

**Separate competitor findings:** [GG.deals' Strange Antiquities page](https://gg.deals/game/strange-antiquities/) and [IsThereAnyDeal's giveaway detail](https://isthereanydeal.com/giveaways/16757/) offer source-attributed Steam player feedback; GG.deals also provides system requirements. These suggest two future detail-page candidates: an official player-review link for a verified game identity, and a small amount of explicitly sourced, store-specific minimum requirements. Existing claim steps, ownership explanations and history already cover the other useful patterns observed. No third-party scores or requirements were copied into this release.

**Scope:** No catalogue timestamps, local database contents, remote settings or source checks changed. No push or deployment occurred.

**Commit message:** `Align open-page refreshes with server time and source expiry`

## 2026-12-04 · 22 · Add sourced minimum memory and storage to game details

**Decision:** The previous GG.deals comparison highlighted a useful question that operating systems and play modes do not answer: how much memory and storage a game lists as its minimum. Add those two compact fields within the existing store-version details, with a link to the full official requirements. Do not infer performance, install/download size or compatibility from them.

**Official observations:** At **2026-12-03 17:14:47 UTC**, the [GOG Overclocked page](https://www.gog.com/en/game/overclocked_a_history_of_violence) listed Windows minimum memory `1 GB RAM` and storage `5 GB available space`; [Epic Strange Antiquities](https://store.epicgames.com/en-US/p/strange-antiquities-e37660) listed `8 GB RAM` and `3 GB SPACE`; [Epic Bread & Fred](https://store.epicgames.com/en-US/p/bread-and-fred-1db362) listed `2 GB RAM` and `1500 MB available space`. These were read from each particular store version, not copied from Steam. The current GOG product/section inputs and Epic promotions feed did not contain these specification fields. No blocked Epic interface was retried.

The [Steam appdetails response for Fallout 76](https://store.steampowered.com/api/appdetails?appids=1151340&cc=US&l=english), read successfully at **2026-12-03 17:14:53.864 UTC**, matched app ID 1151340 and explicitly listed Windows minimum `8 GB RAM` and `96 GB available space`. Save that descriptive observation without changing its offer verification time, deadlines or prior platform facts.

**Changes:**

- Add independent requirements records, validated against the exact store/product, official source and observation time. Three reviewed Epic/GOG profiles cover the observed versions; explicit empty or invalid requirements override fallback data.
- Capture Steam requirements during its existing metadata request, only for explicitly supported operating systems and from the minimum block. Preserve the publisher's units and qualifiers, omit ambiguous/unknown markup, and never use recommended values. Successful empty captures clear old values; failed checks retain the dated record.
- Select requirements and platform/play-mode facts independently across campaigns and product aliases. A new promotion or platform-only check cannot redate or erase separately reviewed requirements. Explicit clearing affects only the corresponding kind of metadata.
- Show the operating-system-specific minimum memory/storage below About, in the existing two-column desktop/one-column mobile details, with Full system requirements linking to the official product. Homepage cards remain unchanged.

**Validation:** All 172 tests, the build and diff checks passed. New tests cover store identity, independent observation dates, empty/invalid captures, conflicting rows, minimum versus recommended values, platform separation, safe rendering, product alias migrations and preservation after failed requests. An independent integration review also passed its 45 focused checks. Actual local Chrome pages for Strange Antiquities, Overclocked, Bread & Fred and Fallout 76 passed at 1440px, 768px, 390px and 320px: exact observed values, correct official source links, visible focus, no page errors or horizontal overflow. Unknown requirements were omitted on Arkheron. Homepage H1 and its two current claim actions remained unchanged. Desktop/mobile screenshots were inspected; analytics were blocked.

**Data audit and limitations:** Removing only Fallout 76's newly recorded requirements from the local JSON yields an object identical to the previous commit. No giveaway evidence or source-health timestamp was renewed, and the local database was not overwritten. Epic/GOG specifications remain manually reviewed descriptive data, linked to the official current requirements; they are not automatically reread by the promotions feed. No push or deployment occurred.

**Player-feedback research:** Steam's [current official review interface](https://partner.steamgames.com/doc/webapi/IUserReviewsService?l=english) replaces the [deprecated appreviews endpoint](https://partner.steamgames.com/doc/store/getreviews?l=english). A future rating feature must retain its review-language/purchase filters and observation time rather than presenting an unexplained percentage. This round does not add copied ratings or a new review-fetch dependency.

**Commit message:** `Add sourced minimum memory and storage to game details`

## 2026-12-04 · 23 · Add independently refreshed Steam player review summaries

**Decision and sources:** Follow the source-attributed player-feedback pattern identified on GG.deals and IsThereAnyDeal in round 21. Use Steam's [current IUserReviewsService documentation](https://partner.steamgames.com/doc/webapi/IUserReviewsService?l=english), rather than its deprecated appreviews endpoint. Fix the request scope to Steam purchases, all languages, all review types, with off-topic activity excluded; save aggregate counts only. These are Steam reviews even when the giveaway is on another store.

**Identity review:** Cross-store mappings were reviewed at **2026-12-03 17:26 UTC**. The [Strange Antiquities publisher announcement](https://iceberg-interactive.prezly.com/one-week-until-strange-antiquities-comes-out-save-the-date-17th-of-september) and [Bread & Fred developer page](https://www.sandcastlesst.com/games/bread-fred/) link their corresponding Steam and Epic products. [GOG Overclocked](https://www.gog.com/en/game/overclocked_a_history_of_violence) and its [Steam listing](https://store.steampowered.com/app/339850/Overclocked_A_History_of_Violence/) identify the same House of Tales base game. Exact product IDs and supplied official URLs must agree; title similarity is insufficient. These mappings do not imply identical builds, features or requirements. Conflicting Steam identities within one game page suppress the section.

**Actual observations:** An official request at **2026-12-03 17:24:02.681 UTC** returned Strange Antiquities' 3,262 positive and 172 negative reviews: 3,434 total, displayed as 95% positive. A bounded metadata pass at **17:34:08.947 UTC** retained that observation and recorded Overclocked 80/27 (107 total, 75%), Fallout 76 59,230/20,258 (79,488 total, 75%), and Arkheron 220/44 (264 total, 83%). Bread & Fred's campaign had ended, so it received an official review link without a new API request.

**Changes:**

- Show Steam player reviews below the existing game description/recommendation, with the percentage, count, statistical scope, independently dated check and official review link. Keep reviews off homepage cards and omit aggregate-rating schema. Missing, invalid or stale numbers leave the source link; zero reviews never means a 0% score.
- Refresh review metadata independently during catalogue checks. Prioritize verified active/upcoming keeps, deduplicate app IDs, reuse successful observations for 12 hours, wait one hour after failures, cap each pass at four sequential eight-second requests, and stop the batch on HTTP 429. Failures never renew giveaway evidence or fail otherwise healthy store checks. No review text, reviewer identity or browser-side review request is retained or introduced.
- Hide numbers after 24 hours and include that expiry in the game's server refresh boundary. Independent review reproduced stale numbers surviving a device-sleep clock gap while reloading; clear them in that path too, retaining the official link. The existing claim eligibility remains independent.
- Preserve separately observed requirements, including explicit clearing, when Epic/GOG promotion-only updates do not supply new requirements. This closes a metadata durability gap found during the integration review.
- Keep the existing visual style; give the review link a 44px minimum target and enough spacing for its keyboard focus outline.

**Validation:** All **198 tests**, the build and diff checks passed. Regression coverage includes identity mismatches, count validation, zero reviews, freshness boundaries, throttling, failed requests, source-health independence, pending refreshes and requirements preservation. Actual Chrome checks passed for four game details at 1440px, 768px, 390px and 320px, plus a browser-only expiry transition: **17 cases**, no page errors or client review-API calls. At every width, the ended Bread & Fred page retained only its source link and the homepage retained two current claim actions. Two initial browser-harness assertions were corrected for the existing uppercase heading style and intentional omission of structured URLs on HTTP localhost; no product behavior was altered for those checks. Desktop/mobile screenshots were inspected, and the final link spacing and target size were checked again. Analytics were blocked and no fixture was persisted.

**Data audit and limitations:** Removing only the new `playerReviews` field yields a catalogue identical to the previous commit. No campaign deadline, verification time, store-health observation or local database content changed. Unknown cross-store identities remain unmapped; ended games do not receive continuing review refreshes. No push or deployment occurred.

**Commit message:** `Add independently refreshed Steam player review summaries`

## 2026-12-04 · 24 · Fix archive restoration and validate claim product identity

**Reproduced user-flow defects:**

1. In actual Chrome, search `bread` on the archive, open Bread & Fred, and use Back. The restored search input still said `bread`, but the counter and visible list both returned to all six records. Reloading also cleared the search.
2. Archive pages render current/upcoming trials but did not register the timer or page-restoration handlers used by tracker/game pages. A trial whose verification expired 15 seconds after rendering remained under Current free trials; a new server render correctly moved it to awaiting confirmation. Campaign start/end boundaries had the same missing lifecycle handling.
3. A saved Steam record for app 123 could carry an explicit claim URL for app 999. An offline successful official recheck verified 123 and renewed its evidence, while preserving the mismatched URL. Homepage/detail claim actions then opened 999, and RSS included the misleading claimable offer. Epic/GOG product overrides had the same domain-only validation gap. This was a reproduced saved-state defect, not a claim that the current live catalogue contained wrong destinations.

**Changes:**

- Reapply archive filtering on initial load and after restored form values settle. Preserve search text, including an intentionally empty search, in the matching browser history entry before leaving or refreshing. Keep other history state and isolate entries by pathname plus store/type query parameters. Recompute visible rows, count and no-results message together. History API failures leave ordinary filtering and native form restoration usable; search text is not added to URLs or analytics.
- Include archive pages in existing server-aligned time and restoration checks. Hide outdated current/upcoming status lists while a boundary/clock refresh is pending, and restore the search before the first possible reload. No source evidence is renewed by this browser behavior.
- Require Steam claim destinations to match all supplied app IDs and require explicit product destinations to agree with the recorded store product. Accept language/query/title variants that preserve identity and retain GOG's official homepage giveaway-banner exception. Reject mismatched or malformed links instead of rewriting them. Existing rendering, RSS and other eligibility checks all use the shared validation.
- Preserve the established page layout, labels and navigation. Update the script cache key for the changed browser behavior.

**Implementation reference:** MDN documents [pageshow on initial and restored visits](https://developer.mozilla.org/en-US/docs/Web/API/Window/pageshow_event) and [history restoration ordering](https://developer.mozilla.org/en-US/docs/Web/API/Window/popstate_event), including form-state restoration after navigation events. The deferred filter pass handles that ordering; the synchronous initial pass protects a page whose refresh boundary is already due.

**Validation:** All **211 tests**, the build and diff checks passed. New regressions cover initial/late input restoration, cached/new documents, clearing, no matches, history failures, immediately due refreshes, pending status removal, three-store product identity and a successful source refresh that must not publish a mismatched claim. Four pre-existing test failures exposed semantically named Steam fixture IDs inconsistent with their numeric app URLs; fixture identities were corrected without weakening assertions. Independent lifecycle review found no remaining ordering conflict.

Chrome checks passed at **1440px, 768px, 390px and 320px** through store selection, scoped archive navigation, search, game detail, Back/Forward, reload, filter changes, empty results and clearing. Three browser-only campaigns crossed an end, a verification expiry and an announced start; each loaded one replacement page, updated the classification and retained the search. **Seven browser scenarios** passed with no page errors or horizontal overflow. Desktop/mobile screenshots were inspected, analytics were blocked, and fixtures were not persisted.

**Data audit:** All ten current catalogue destinations are identical to their values under the previous validator, including the GOG banner. Catalogue data and every observation timestamp remain unchanged. No local database overwrite, push or deployment occurred.

**Commit message:** `Fix archive restoration and validate claim product identity`

## 2026-12-04 · 25 · Show verified Epic mystery-game reveal schedules

**Coverage research:** A fresh three-store source pass at **2026-12-03 17:50:45.663 UTC** completed successfully with eight HTTP 200 responses and no new Steam candidates. The current claimable games remain Epic's Strange Antiquities and GOG's Overclocked. Fallout 76's ongoing trial and its descriptive metadata were rechecked. Arkheron's publisher-only observation remains unchanged, as do player-review counts and every campaign's start/end dates.

[FreeToKeep's homepage](https://freetokeep.gg/), [Steam listing](https://freetokeep.gg/steam) and [Epic listing](https://freetokeep.gg/epic), read at **17:50:41–17:51:01 UTC**, added no new confirmed PC game beyond the existing catalogue. GamerPower's three corresponding game feeds at **17:51:02 UTC** likewise added no qualifying candidate. MAFIA HOTEL still lacked complete official US/USD evidence; Hidden around the World's mobile offers and Dwarven Realms' external reward-key conditions remain outside the direct-store PC scope. No challenged Epic product or GraphQL interface was retried.

**New evidence:** Both FreeToKeep and the actual [official US Epic promotions response](https://store-site-backend-static.ak.epicgames.com/freeGamesPromotions?locale=en-US&country=US&allowCountries=US) contain a mystery-game reveal scheduled for **2026-12-10 16:00 UTC**. The official record is an active vaulted placeholder with no product identity: `OTHERS`, `freegames/vaulted`, an empty tag list, zero USD placeholder prices, `productSlug: "[]"`, and a future zero-pay promotion window. FreeToKeep's outgoing `/p/[]` path is not a valid game destination. The useful information is the reveal schedule, not a new claimable game.

**Changes:**

- Parse offers and supported mystery-reveal metadata from one Epic request, preserving the existing offers-only reader for discovery callers. Keep reveal records outside the game events array and retain the actual source-observation time.
- Show a compact **Mystery game reveal** row under the existing Coming soon section on the homepage and Epic page, linking to [Epic's official free-games page](https://store.epicgames.com/en-US/free-games). Keep current game counts, claim actions, game detail URLs, RSS and sitemap membership unchanged.
- Validate the source, record identity, exact dates and independent 24-hour evidence window before display. Group simultaneous unnamed reveals into one schedule row without inventing titles or a count of free games.
- Replace the schedule after a successful feed check, clear it on a successful empty result, and preserve its original observation on failure. Hide it at its reveal time or evidence expiry. The corresponding open pages refresh at that boundary; client cleanup also handles clock changes and preserves unrelated named announcements.
- Parse the newly supported metadata from the response already captured at 17:50:45.663 UTC, rather than performing a redundant check or assigning a later verification time.

**Validation:** All **222 tests**, the build and diff checks passed. New tests cover placeholder exclusions, price ambiguity, single-request behavior, exact reveal/verification boundaries, source failures and clearing, cross-store display scope, shared-section cleanup, and exclusion from claims, RSS, game pages and sitemap. Actual Chrome homepage/Epic checks passed at **1440px, 768px, 390px and 320px**, with New York and Shanghai date rendering, visible keyboard focus, no page errors or horizontal overflow. Two browser-only expiry transitions each requested one new document, removed the reveal, and retained a valid current claim and a separate named upcoming game: **10 browser scenarios** total. Desktop/mobile screenshots were inspected; analytics were blocked and no fixture was persisted. The local sitemap still contains **16 URLs** and RSS **two offers**.

**Operational audit and scope:** Independent health/manual-review checks found the existing automatic-source and manual-evidence reporting consistent across source failure, evidence expiry, invalid claim links, date-only deadlines and future announcements. No monitoring endpoint or production setting was changed. All ten game records retain their identities and campaign dates. The local catalogue and build changed; no local database overwrite, push or deployment occurred. The mystery game's identity, platform details and actual future eligibility still require a new official check once revealed.

**Commit message:** `Show verified Epic mystery-game reveal schedules`

## 2026-12-04 · 26 · Align trial breadcrumbs and declare the site name

**Actual-page audit:** Rendered all **16 canonical pages** from the current catalogue with an HTTPS origin and checked their titles, descriptions, H1s, visible content and JSON-LD. An independent local crawl traversed **27 internal page URLs** without a missing page or broken anchor; every game was discoverable somewhere. The meaningful navigation problem was more specific: all **six Steam trial details** pointed their visible and structured breadcrumb to `/steam/`, which intentionally contains only free-to-keep offers. None of those trials appeared on that parent page, although all six were present in the Steam trial archive.

**Changes:**

- Give trial detail pages a store-specific trial breadcrumb linking to `/archive/?type=trial&store=...`. Derive its visible label/link and `BreadcrumbList` entry from the same parent object. Current, announced and ended trials all use this route; free-to-keep pages retain their existing storefront parent.
- Keep permanent game canonicals, the archive's base canonical and sitemap membership unchanged. A useful filtered navigation destination does not create a new indexed category page.
- Add a minimal `WebSite` record to the HTTPS root homepage, using the visible **Dropweek** name and canonical homepage URL. Keep it off storefront pages and HTTP/invalid-origin previews. Do not invent a search action, organization identity or alternate brand.

**Research and editorial decision:** Google's [breadcrumb guidance](https://developers.google.com/search/docs/appearance/structured-data/breadcrumb) treats the trail as navigational context. Its [site-name guidance](https://developers.google.com/search/docs/appearance/site-names) identifies homepage `WebSite` markup as a way to express the preferred name alongside visible branding and Open Graph metadata. These changes clarify existing content; no search-display or ranking outcome is claimed. The [title](https://developers.google.com/search/docs/appearance/title-link) and [snippet](https://developers.google.com/search/docs/appearance/snippet) review did not justify adding keyword paragraphs or enforcing an arbitrary character count. State-aware descriptions remain intact. Adding a bare cutoff date to snippets was deferred because a UTC source day can differ from the visitor-local day displayed on the page; no timezone assumption was introduced into that copy.

**Validation:** All **224 tests**, the build and diff checks passed. New regressions verify matching visible/structured parents across all three stores and active/announced/ended trial states, actual reachability from the archive, canonical stability, homepage brand consistency and omission of URL metadata from local previews. A second independent render review confirmed all six real trial parents contain their game links and the homepage schema agrees with its canonical.

Actual Chrome completed each of the six real trial → filtered archive → same trial round trips at **1440px, 768px, 390px and 320px**, with visible keyboard focus and no page errors or horizontal overflow. Four additional keep-detail checks confirmed their original store parents: **28 browser scenarios**. Long-title breadcrumb screenshots were inspected at desktop and narrow mobile sizes. The homepage H1 and two current claim actions remained unchanged; analytics were blocked.

**Scope:** No offer data, source verification, local database or remote setting changed. No push, deployment, Search Console submission or public indexing validation occurred.

**Commit message:** `Align trial breadcrumbs and declare the site name`

## 2026-12-04 · 27 · Enrich the Asleep giveaway archive with official game details

**Content gap and evidence:** Asleep: Act 1 was the only tracked free-to-keep game without operating-system, play-mode or minimum-requirements facts. Read its [official Steam app-details response](https://store.steampowered.com/api/appdetails?appids=1583850&cc=US&l=english) successfully at **2026-12-03 18:07:30.396 UTC**, confirming app 1583850 is the full game. An independent read of the [official product page](https://store.steampowered.com/app/1583850/) at **18:07:42 UTC** checked the Act 1 description and single-player classification. These are descriptive observations, not a new giveaway check.

**Changes:**

- Expand the short synopsis into an original, source-based description of Ana Lúcia's setting, exploration, sketchbook, puzzles and light/darkness mechanics. The same synopsis supplies the visible About section and VideoGame description; the page's search title and snippet still identify the giveaway as ended.
- Add Windows, macOS and Linux support and single-player mode. Record the official minimum 1 GB RAM for each platform and 1 GB storage for Windows/macOS. The Linux minimum section supplies no storage value, so none is inferred. Recommended values and outdated OS-version labels are not presented as minimum or modern compatibility guarantees.
- Keep the existing official full-requirements link and layout. Correct the editorial note from creatures that “fear” the flashlight to how each creature “responds,” since the official description says light can attract as well as deter enemies.

**Validation:** All **32 relevant existing tests**, the build and diff checks passed. An independent data review and a whole-catalogue comparison confirmed that only this game's synopsis, facts and requirements changed: campaign dates, giveaway verification, source-health records, other games and player reviews are identical to the previous commit. No new tests were added solely to repeat the copy.

Actual Chrome checks passed at **1440px, 768px, 390px and 320px**: all seven fact rows were correct, the source link retained visible keyboard focus, and no horizontal overflow or page errors occurred. Desktop/mobile screenshots were inspected. The hero still says Giveaway ended with its original **November 2, 2026** cutoff, has no claim action or claiming instructions, and retains the Steam breadcrumb and two currently claimable alternatives. HTTPS structured data contains the new synopsis; homepage claims and RSS remain at **two**, and the sitemap at **16 URLs**. Analytics were blocked during browser checks.

**Scope:** No refresh of the historical promotion, local database overwrite, push or deployment occurred. The historical review section retains its existing official Steam link without inventing a review score.

**Commit message:** `Enrich the Asleep giveaway archive with official game details`

## 2026-12-04 · 28 · Keep navigation and archive search usable with assistive settings

**Reproduced problems:**

1. In actual Chrome with the root text size doubled, the non-wrapping header expanded the page to **668px at a 390px viewport**, **584px at 320px**, and **787px at 768px**. The same problem affected the homepage, archive, game detail and Steam page. The navigation links extended beyond the screen.
2. An independent Chrome accessibility-tree inspection found that filtering the archive from six rows to one exposed only the number `1` in an unnamed live region. A zero-result search exposed both the bare `0` and a separate status region for the empty-state message. This established incomplete/duplicated status semantics, not an observed screen-reader speech transcript.

**Changes:**

- Allow the header and its navigation to wrap according to available space. Use a minimum height instead of a fixed height, retain minimum link targets, and keep the normal desktop/mobile header heights and visual design unchanged. No links, labels or focus targets are hidden to make the layout fit.
- Replace the separate count/empty live regions with one persistent, visually hidden, atomic status region. Report complete sentences for matched offers, no results and a cleared search. Keep the visible badge and empty state, preserve focus in the search field, and avoid rewriting the status when its message is unchanged.
- Update the stylesheet and script cache keys. Existing archive filtering, history restoration, URL behavior and analytics privacy remain intact.

**Implementation references:** W3C's [text-resizing explanation](https://www.w3.org/WAI/WCAG22/Understanding/resize-text.html) describes retaining content and controls when users enlarge text. Its [status-message guidance](https://www.w3.org/WAI/WCAG21/Understanding/status-messages.html) distinguishes a search-result status from the result list itself. These guided the narrow fixes; this round does not claim a full WCAG conformance audit.

**Validation:** All **224 existing tests**, the build and diff checks passed. No tests were added merely to repeat the new wording or CSS. Actual Chrome covered four representative pages at **1440px, 768px, 390px and 320px**, each at **100%, 150% and 200% root text size**: **48 layout cases**, with no horizontal overflow or controls clipped by an ancestor. Normal header heights remained **75px desktop/tablet and 61px mobile**, including the border. Desktop/mobile screenshots, enlarged navigation and a narrow enlarged game detail were inspected; final normal-size screenshots waited for the real game artwork to load successfully.

Four search journeys verified filtering, zero results, clearing and detail → Back restoration. The accessibility tree had exactly one polite, atomic status region with a complete message; a search edit retaining the same match count caused no redundant status mutation. No page errors occurred, and analytics were blocked. An independent browser review also confirmed the search semantics and 200% text layout at 390px/768px. Screen-reader audio and OS-level magnification were not tested.

**Scope:** No catalogue, verification timestamp, database, external service or deployment setting changed. No push or deployment occurred.

**Commit message:** `Improve enlarged-text navigation and archive search announcements`

## 2026-12-04 · 29 · Prevent recurring Steam leads from starving failed checks

**Reproduced coverage defect:** An offline source audit found that the six-entry discovery limit counted candidate keys rather than games. Three apps mentioned by both GamerPower and Steam featured promotions could consume all six entries while producing only three actual game checks. More seriously, after an official request failed, recurring negative leads could prevent that app from ever retrying: rejected entries were removed, recreated from the feed with no `lastChecked`, and sorted ahead of every previously attempted candidate. The same failure occurred with direct product links and GamerPower redirects. These were reproducible source-response scenarios, not a claim that an additional live giveaway had been verified.

**Changes:**

- Order pending work by its last actual attempt, or its original first-seen time when never attempted. A rejected lead reappearing in a later feed joins at that later time, allowing older requests to retry. Invalid/future attempt times fall back to valid arrival evidence.
- Count up to **six distinct new apps** per pass. Independently bound unknown redirect resolution to **six HEAD requests**, preserving manual redirect handling. Existing tracked apps keep their independent rechecks.
- Share the attempt time across every known candidate for a selected app before its official request, including candidates beyond the selected batch and checks that subsequently fail. Another source's stale candidate cannot move the same failed app ahead again.
- Keep the existing candidate persistence format and official publication criteria. Source errors still prevent automatic publication of new offers; queue position alone never verifies availability.

**Validation:** Six new behavior tests run against the previous committed source produced **five failures and one pass**; all six pass with the final implementation. They cover repeated duplicate sources, direct/redirect recovery across successive passes, unique-game and redirect limits, stale duplicate candidates after a failed request, and invalid/future attempt dates. The recovered offer is verified to reach both the homepage claim action and RSS exactly once, while negative results remain unpublished. An independent offline review also checked **506 recurring negative apps** and the last selected app's later duplicate candidate: the older failed game retried and duplicate attempt ages stayed consistent.

All **230 tests**, the build and diff checks passed. The restarted local Worker returned HTTP 200 for the homepage, RSS and sitemap, retaining **two actual current claim actions**, **two feed entries** and **16 sitemap URLs**. This backend change did not require another visual redesign check. No live store requests, offer timestamps, catalogue files, database contents, public API fields or remote settings were changed; no push or deployment occurred.

**Additional audit findings:** Sitemap membership and canonical behavior already matched the intended pages, and open pages already refresh at least hourly to discover new offers. No speculative metadata was added. A separate reproduced Steam parsing issue remains for the next iteration: a successful HTTP response with missing visibility or mismatched app identity currently looks like an explicit withdrawal instead of missing evidence. Another lower-priority scenario involves an overlapping publisher-verified keep record suppressing a newly verified store-license proposal; the current publisher record is a trial, so this was not observed in the live catalogue.

**Commit message:** `Prevent repeated Steam discovery leads from starving retries`

## 2026-12-04 · 30 · Preserve Steam evidence when official responses are incomplete

**Reproduced reliability defect:** A matching Steam page without `visible`, or an HTTP 200 metadata response with a missing/wrong `steam_appid`, was treated like an explicit withdrawal. The refresh returned success, advanced the store check and added `unconfirmedAt` to an existing offer. Independent inspection found the same failure for trial windows with another app ID or missing/contradictory dates, and for malformed license conditions. These are different from an HTTP request failure, which already retained previous evidence.

**Official format check:** Saved two successful responses from the [Fallout 76 US Steam page](https://store.steampowered.com/app/1151340/?cc=US&l=english) and [app-details endpoint](https://store.steampowered.com/api/appdetails?appids=1151340&cc=US&l=english), with capture timestamp **2026-12-03 18:36:03.759 UTC**. The real page uses numeric success/visibility, nullable country restriction, a trial with valid epoch dates and a nullable related app ID, empty purchase-options arrays and nullable free-license fields. Metadata uses a numeric game ID, string type and boolean `is_free`. This was a parser investigation; the saved catalogue was not reverified or updated.

**Changes:**

- Validate identity and required metadata before deciding whether a product is ineligible. Unknown visibility, malformed restriction flags, missing/contradictory app identity or missing type/name/payment classification now fail the check. Source IDs and parent-game references no longer accept booleans as numeric IDs.
- Validate a supplied trial object's identity and ordered start/end dates. Missing or contradictory trial evidence fails the check; valid active/expired windows and ordinary absent/null optional fields keep their existing meanings.
- Distinguish missing free-license prices, deadlines or conditions from explicit negative evidence. Preserve zero prices, false/zero conditions and the observed null defaults. Known positive prices, bundles, parent-game dependencies, recurring/commercial licenses, sets and counts other than one still exclude the offer.
- Keep the existing failure path: retain the original offer and its verification timestamp, report the source problem, and preserve independent successful app checks. Unknown evidence cannot automatically publish a new game or pass explicit approval.

**Validation:** Six new behavior tests produced **five failures and one pass** against the fixed pre-change source, then all passed with the final implementation. Their variants cover missing/mismatched identity, visibility, trial windows, minimum publication metadata, parent IDs, free-license prices/deadlines/conditions, explicit-negative controls, discovery/approval and partial success across two apps. The old conditional-license test's empty-price example was replaced with an explicit positive price; the empty price now has its own required failure-and-retention assertion instead of being silently treated as a withdrawal.

All **236 tests**, the build and diff checks passed. The final parser replayed the captured real Steam responses offline and correctly recognized Fallout 76's **December 2–9 trial**, Windows facts and **8 GB RAM / 96 GB storage** requirements, without saving that result. Independent review confirmed the identified gaps were closed and valid real null/zero values remained supported. No frontend behavior or styling changed; local homepage/feed/sitemap smoke checks retained the existing **two claims**, **two feed items** and **16 sitemap URLs**.

**Scope:** Only the two format-check requests contacted Steam; all fault-injection scenarios used offline fixtures. No live offer, source timestamp, local database content, remote setting, push or deployment changed.

**Commit message:** `Preserve Steam offer evidence when source responses are incomplete`

## 2026-12-04 · 31 · Separate publisher evidence from Steam store licenses

**Reproduced defects:** Three paths shared the same campaign-matching error. An expired publisher keep observation could consume a newly verified Steam proposal without publishing it. Explicit Steam approval could instead renew that publisher record while retaining the old publisher source and instructions. When a publisher record preceded an existing store record, matching the publisher first could incorrectly mark the independently successful store recheck as unconfirmed. Simply adding a separate store record also exposed duplicate claim buttons, claiming guides and RSS entries when both keep records were fresh.

**Changes:**

- Match Steam store campaigns independently of publisher-reviewed records in automatic discovery, rechecks and explicit approval. Preserve the original publisher ID, source, terms, dates, instructions and verification time. New store campaigns keep a stable game URL and their own verification evidence; repeated checks reuse the store campaign.
- Allocate an unused campaign ID when the generated store ID already belongs to another record. A publisher ID collision can no longer create duplicate identifiers or make later updates overwrite the wrong event.
- Prefer an active, fresh, correctly linked Steam store keep offer for the same product's current claim action, claiming guide, recommendations and RSS entry. Preserve both records in the full history and preserve the publisher's independent manual-review deadline. An unavailable store offer does not revive expired or withdrawn publisher evidence.
- Keep publisher trials and ordinary Steam free weekends separate because their access terms can differ. Both play options and the publisher instructions remain available when independently valid. Label a publisher keep history source as **Publisher announcement**, rather than trial instructions.

**Live coverage check:** Seven competitor/discovery pages were read successfully at **2026-12-03 18:48:29 UTC**: [FreeToKeep's homepage](https://freetokeep.gg/), its [Steam](https://freetokeep.gg/steam), [Epic](https://freetokeep.gg/epic) and [GOG](https://freetokeep.gg/gog) pages, plus GamerPower's [Steam](https://www.gamerpower.com/api/giveaways?platform=steam&type=game), [Epic](https://www.gamerpower.com/api/giveaways?platform=epic-games-store&type=game) and [GOG](https://www.gamerpower.com/api/giveaways?platform=gog&type=game) game feeds. No new direct PC keep offer was established. FreeToKeep's count rose from 15 to 17 with Prime Gaming offers, including Bloodshed and Space Marine: Master Crafted Edition; the new announced titles were also marked Prime Gaming. Their redemption platform does not establish a subscription-free store giveaway. Dwarven Realms still requires Alienware points for a key, and the mobile Hidden around the World offers remain outside this site's scope. MAFIA HOTEL still lacks reviewed US/USD evidence; no challenged Epic product/GraphQL route was retried.

The normal official refresh began at **18:57:00.831 UTC** and completed with **eight HTTP 200 responses**, all three stores healthy and zero pending candidates. Current direct keeps remain **Strange Antiquities on Epic** and **Overclocked on GOG**; the Epic mystery reveal remains unnamed. A full catalogue comparison showed only independently refreshed observation timestamps changed: campaign terms, record identities, descriptions, player reviews and the publisher record were preserved. Arkheron's publisher verification remains **08:27:08 UTC**, rather than being renewed by this automated pass. Raw responses and a compact request/change report were saved under the ignored local runtime directory.

**Validation:** Eight new regressions yielded **seven failures and one pass** against fixed pre-change core/render/feed snapshots, then passed with the final implementation. They cover automatic/explicit approval, fresh/stale publisher evidence, both record orders, cross-date ID/URL stability, source-preserving keep presentation, eligibility-based fallback, distinct trial access and ID collisions. All **244 tests**, the build and diff checks passed. Independent review confirmed that invalid links, future/stale evidence and ended or unconfirmed store records cannot suppress a valid publisher fallback.

Actual Chrome exercised temporary overlapping keep and trial fixtures at **1440px, 768px, 390px and 320px**: **eight scenarios**, with one keep action/guide, both history sources, two distinct trial play actions, publisher instructions, visible claim focus and no page errors or overflow. Desktop/mobile screenshots were inspected. The initial browser assertion was narrowed to the history list's source links because the section also contains the existing How we verify link. All fixtures stayed in browser routing, with analytics blocked. Actual catalogue checks retained **two homepage claims**, Arkheron's existing play/instructions links, **two RSS items** and **16 sitemap URLs**.

**Scope:** Local catalogue observations and code changed. No publisher evidence was renewed automatically, no fixture entered the saved catalogue, no local database was overwritten, and no push or deployment occurred.

**Commit message:** `Keep publisher evidence separate from verified Steam licenses`

## 2026-12-04 · 32 · Make archived offers easier to open and read

**Observed problems:** Actual Chrome keyboard navigation required **12 Tab stops for six archive rows** because the title and adjacent arrow linked to the same detail page. During the follow-up layout check, 200% root text at 768px also exposed an existing readability defect: the fixed image and date widths squeezed the game title into a nearly single-character column, with the first row reaching **913px tall**. A page-level overflow check alone had not detected this cramped inner layout.

**Changes:**

- Make each historical offer one native, full-row link containing its artwork, game heading, store, type and dates. Keep the existing article ID and search attributes, use an explicit accessible link name, and mark the arrow as decorative. The title, arrow and date area now share the same larger click target and one keyboard stop.
- Highlight the title and arrow on row hover or keyboard focus. Preserve fragment targeting while allowing the stronger keyboard focus outline to take precedence.
- Size archive row layouts against their own available width in text-relative units. Keep the desktop arrangement when it fits, use the established compact arrangement for narrower rows, and stack the artwork, title and dates when enlarged text leaves too little space. This also applies to the homepage's recently ended offers.

**Validation:** All **244 existing tests**, the build and diff checks passed; no tests were added just to repeat the markup or styling. Actual Chrome checked archive and homepage journeys at **1440px, 768px, 390px and 320px**, including 100% and 200% root text. All six archive records now take **six Tab stops**, retain their distinct destination URLs and expose one named link per article in the accessibility tree. Enter, arrow/date-area clicks, detail → Back search restoration, zero results, clearing, and fragment/focus styling passed. No page errors, horizontal overflow or row children outside their bounds were found. At 768px/200%, the first row now measures approximately **229px** rather than 913px.

Normal desktop/mobile and enlarged tablet/mobile screenshots were inspected with all game artwork loaded. An independent Chrome review also checked the longest title, semantic headings and dates, and fragment-to-keyboard focus at 768/390/320px. This is root-text enlargement testing, not a claim of a completed screen-reader or OS magnification audit. The final feed smoke check corrected a temporary harness URL from the nonexistent `/feed.xml` to the existing `/giveaways.xml`; the actual feed still has **two items** and the sitemap **16 URLs**. No product route change was required.

**Scope:** Only rendering, styles and this log changed. Existing page URLs, catalogue evidence, filtering rules, database and remote settings remain unchanged. No push or deployment occurred.

**Commit message:** `Simplify archive links and adapt rows to enlarged text`

## 2026-12-04 · 33 · Give ended-game visitors a direct route to offer history

**Finding:** An independent audit checked all 16 rendered pages, including HTTPS metadata output. Titles, descriptions and VideoGame summaries matched the current offer states. It also found a mismatch between an ended page's promise and its navigation: six ended detail titles explicitly offer **Offer History**, but the hero only linked back to current giveaways. At 390×844, Bread and Fred's history began about 2432px down the page and Asleep's about 2581px; alternative games appeared much earlier. Readers looking up a past promotion had no direct route to its dates and official evidence.

**Change:** Add **View offer history** beside the ended state, before the existing current-giveaways link. Use a native same-page fragment pointing to the history heading. Make that heading a programmatic focus target and label its section, so keyboard activation moves focus as well as the viewport. Apply the shortcut to ended offers and unverified announcements whose window has ended. Keep active claim actions, the existing page order and permanent game URLs.

**Validation:** All **244 existing tests**, the build and diff checks passed. Actual Chrome completed all six real ended detail journeys at **1440px, 768px, 390px and 320px**: **24 journeys**. Each shortcut reached the named, visibly focused heading with the official source visible; Tab continued into the history links. Native Back restored the URL and previous scroll position. Four active-page controls retained their claim button without the new ended-state shortcut. HTTPS canonical checks retained the original game URL without the fragment. Desktop/mobile hero and destination screenshots were inspected, with no horizontal overflow or page errors; analytics were blocked. No custom Back-focus restoration was introduced.

**Scope:** Rendering and this log only; no catalogue, source check, database, stylesheet, public route or remote setting changed. No push or deployment occurred. The audit also identified a separate activity-specific clarification for Arkheron's Friend Pass; that remains a candidate for an independently sourced follow-up, rather than changing its evergreen game synopsis.

**Commit message:** `Link ended game pages directly to offer history`

## 2026-12-04 · 34 · Explain the Friend Pass entry point while its trial evidence is valid

**Finding and official evidence:** The content audit found that Arkheron's current trial detail never named **Friend Pass**, although the saved publisher announcement described that access method. The [publisher announcement](https://www.arkheron.com/en_US/news/play-arkheron-free-with-friend-pass/) was read successfully at **2026-12-03 19:18:21.888 UTC** and still states that Friend Pass free play extends through December 20. The [US English Steam product page](https://store.steampowered.com/app/3333850/?cc=US&l=english) was read successfully at **19:18:47.058 UTC**; it shows a **Download Arkheron Friend Pass** heading with a Download action for app 4251130, alongside paid base-game purchase options. Both HTTP 200 responses were saved under the ignored local runtime directory. No download, installation or account action was performed.

**Changes:**

- Record a concise, manually reviewed `accessInstructions` note on this publisher campaign, identifying the exact Steam heading and Download action. Complete the manual campaign recheck at **19:18:47.058 UTC**; retain its existing ID, product, source, dates and unknown deadline hour. This moves its independent manual-review deadline to **2026-12-04 19:18:47.058 UTC**, without advancing automatic store checks or other game evidence.
- Display the note only on an active publisher trial's detail page with a valid publisher source. Keep it out of evergreen game descriptions, VideoGame data, homepage listings and the archive. The site's current giveaway list remains limited to free-to-keep games.
- Remove access notes alongside their play/instruction actions at the offer deadline, evidence-refresh boundary or detected clock change, including before a replacement document loads. Keep historical source links available. Update the script cache key and document the maintenance rule.

**Validation:** Three new rendering behavior tests cover HTML escaping, source/status restrictions, unchanged structured summaries and detail-only display. The existing browser-clock harness now matches individual selector groups and checks access-note lifecycle; a new case verifies that a single offer's deadline does not remove another offer's instructions. All **248 tests**, the build and diff checks passed.

Actual Chrome checked the live detail at **1440px, 768px, 390px and 320px**, with visible keyboard focus, loaded artwork and no horizontal overflow or page errors. Desktop/mobile screenshots were inspected. Two isolated browser fixtures crossed an exact deadline and a date-only trial's verification expiry: before-unload observations confirmed that notes and actions were removed before navigation, and the replacement retained the history source. These fixtures did not enter the saved catalogue. The actual homepage still has two claim actions, and the Arkheron VideoGame description remains evergreen.

**Scope:** This is a manually sourced access clarification and one publisher recheck, not an automated renewal or a new free-to-keep offer. No automatic catalogue refresh, database overwrite, push or deployment occurred.

**Commit message:** `Clarify publisher trial access and expire its instructions`

## 2026-12-04 · 35 · Keep incomplete Epic eligibility separate from withdrawal

**Reproduced defect:** A successful Epic response containing an otherwise valid current or future giveaway but missing `isCodeRedemptionOnly` or `tags` returned a healthy empty result. The merge advanced the source check and added `unconfirmedAt` to the saved promotion, the same result as an explicit key-only or mobile-only offer. Missing/malformed categories, classification fields and product identities exposed the same incomplete-evidence path.

**Changes:**

- Classify eligibility as confirmed, explicitly excluded, or unknown. Require usable base-game/status fields, a boolean key-only flag, and complete nonempty category/platform lists for a qualifying window. Unknown fields or malformed list entries fail the check instead of silently withdrawing an existing record.
- Keep explicit key-only, mobile-only, non-base-game and inactive evidence as valid exclusions. Continue ignoring ordinary, expired and partially discounted rows without imposing irrelevant giveaway requirements. A paid current quote does not skip an independently announced future giveaway's qualification.
- Require a usable title, product ID, offer ID and official product destination before publishing. The prior unsafe-slug fixture now expects an incomplete-source failure instead of a successful empty result: an unusable destination does not prove that the promotion was withdrawn.
- Preserve existing source-failure behavior: retain original campaign evidence and verification timestamps, mark the attempt unsuccessful, and allow independent Steam/GOG checks to succeed. Missing evidence cannot publish a new current or announced game.

**Validation:** Five new integration tests produced **three failures and two passes** against the fixed pre-change `db1ca835` parser/catalogue snapshots, then **five passes** with the final implementation. They cover current and future evidence retention, first-publication refusal, explicit exclusions, empty/malformed/mixed lists and unrelated feed rows. A further identity test checks missing/invalid title, namespace, offer ID and destination. All **254 tests**, the build and diff checks passed. Independent review confirmed the exclusion priorities and the paid-now/free-later case.

The final parser replayed the saved **2026-12-03 18:57:00.831 UTC** official US response offline and returned exactly the same Strange Antiquities offer and December 10 mystery reveal as the previous parser. This is format-compatibility evidence, not a new live verification. The restarted Worker retained **two homepage claims**, **two RSS items** and **16 sitemap URLs**. No frontend styling changed, so another visual redesign check was unnecessary.

**Scope:** Parser, tests, maintenance notes and this log only. No live source request, catalogue timestamp, database, push or deployment changed.

**Commit message:** `Preserve Epic evidence when giveaway eligibility is incomplete`

## 2026-12-04 · 36 · Preserve GOG history when a source is observed after its previous deadline

**Reproduced defect and evidence limit:** GOG's product/section pair was used as a permanent promotion ID. In an offline sequence where a giveaway ended and that same pair later returned with a new deadline, the merge overwrote the old end date and retained the first observation from the earlier window. Only one record remained. The saved official section response supplies a product and end time, but no independent campaign ID or start time. It therefore cannot prove whether a later observation is a new giveaway or an extension noticed after the earlier deadline.

**Changes:**

- Retain the product/section pair as `sourceOfferId`. Match it, together with the product ID, only to a unique previous window whose recorded deadline has not passed. Continue that window's public ID and first observation through valid deadline corrections and temporary withdrawal/recovery.
- At or after the previous deadline, preserve the historical record and create a new **First verified** window. Allocate an unused ID if the source ID or timestamp suffix is occupied. Subsequent checks find that new window by source identity, so they do not create duplicates or change its URL.
- Support legacy records without the new field by matching their original source-based ID while still open. New windows share the existing product's game URL and do not inherit the old campaign's verification, withdrawal flag, instructions or campaign-specific notes. Independently reviewed requirements remain available through the same game's history with their original observation time.
- Treat multiple unfinished matches or conflicting duplicate source rows as an unsuccessful GOG check. Perform the merge within the settled source promise so independent Steam/Epic updates survive this conflict.

**Validation:** Seven new behavior tests produced **six failures and one pass** against fixed pre-change `9cfff98` reader/catalogue snapshots, then **seven passes** with the final implementation. They cover the exact expiry boundary, immutable old history, repeat checks and renamed games, deadline extension/shortening, temporary withdrawal, legacy data, ID collisions and conflicts with an independently successful Epic offer. All **261 tests**, the build and diff checks passed. Independent review also verified that old system requirements can still be displayed without renewing their metadata.

The saved **2026-12-03 18:57:00.831 UTC** official GOG responses were replayed offline to check the source identity. Separate temporary response fixtures simulated two windows for the same product; they are not evidence of a real second Overclocked giveaway. Actual Chrome inspected those fixtures at **1440px, 768px, 390px and 320px**: one current claim/guide, two correctly dated history entries, one already-ended archive row and a stable game URL. The fixture RSS had one current item; after both windows expired, its archive had two records. Desktop/mobile timeline screenshots showed both First verified labels, with no page errors or overflow.

**Scope:** Code, tests and documentation only. Fixtures stayed in the ignored runtime directory/browser routes. The restarted real catalogue still shows **two homepage claims**, **two RSS items**, **16 sitemap URLs** and only **one real Overclocked history entry**. No actual offer, source timestamp, local database, push or deployment changed.

**Commit message:** `Preserve GOG history across repeated giveaway windows`

## 2026-12-04 · 37 · Verify Epic announcement prices and exact promotion windows

**Reproduced defects:** Two remaining evidence paths bypassed the previous qualification fix. Removing the original price or currency from an already recorded future giveaway marked the source healthy, advanced its check and flagged the announcement as unconfirmed. For fully discounted windows, missing endpoints were silently skipped, while permissive date parsing converted date-only strings and impossible calendar dates into exact times. An input without a timezone produced deadlines eight hours apart under UTC versus America/Los_Angeles, including different campaign IDs. These were controlled offline response scenarios.

**Changes:**

- Require a future giveaway's normally paid US base price. Missing/malformed price or currency fails the source check; an explicit zero regular price or known non-USD quote remains a valid exclusion. A positive current price still permits a properly verified future announcement.
- Require full, valid ISO instants with explicit timezone offsets for named-game promotion windows. Reject missing endpoints, date-only or timezone-free input, impossible dates/times and unordered intervals. Equivalent explicit offsets normalize to the same campaign identity.
- Validate supplied promotion groups and discount evidence. Optional absent/null groups, valid non-free discounts and valid expired windows retain their existing meanings. Unknown evidence preserves saved events and original check times and cannot publish a new game.
- Preserve the separate mystery-placeholder behavior: an unusable reveal date produces no announcement, without turning a valid named giveaway into a failed feed. Publisher-reviewed date-only offers are unaffected.

**Validation:** Seven new behavior tests produced **three failures and four passes** against fixed pre-change `a3a5d78` snapshots, then **seven passes** with the final parser. They cover retention and first-publication refusal, exact-time validation, malformed groups/discounts, future price evidence, offset identity, a real leap day, explicit exclusions, and the announcement-to-live transition. In particular, reaching an announced start still cannot create a claim button without a new live free-price check. All **268 tests**, the build and diff checks passed; independent review found no issue within this contract.

The saved official **2026-12-03 18:57:00.831 UTC** feed replayed identically to the previous parser: Strange Antiquities and the December 10 mystery reveal. The restarted local Worker retained two homepage claims, two RSS entries and 16 sitemap URLs. No frontend layout or visitor-timezone display changed.

**Competitor check:** At **19:39:42–43 UTC**, [FreeToKeep's homepage](https://freetokeep.gg/), its [Steam](https://freetokeep.gg/steam), [Epic](https://freetokeep.gg/epic) and [GOG](https://freetokeep.gg/gog) pages and the three GamerPower [Steam](https://www.gamerpower.com/api/giveaways?platform=steam&type=game), [Epic](https://www.gamerpower.com/api/giveaways?platform=epic-games-store&type=game) and [GOG](https://www.gamerpower.com/api/giveaways?platform=gog&type=game) discovery feeds all returned HTTP 200. No new qualifying direct PC keep offer appeared. FreeToKeep's homepage count fell from 17 to 16 and no longer listed MAFIA HOTEL, but its Epic page and GamerPower still listed it. That disagreement establishes neither official expiry nor current US eligibility. Prime, key/points and mobile exclusions remain appropriate.

FreeToKeep's [Strange Antiquities detail](https://freetokeep.gg/game/strange-antiquities) also returned HTTP 200 at **19:40:11 UTC** and offers trailer videos. A verified official gameplay-trailer link is a possible later content improvement; the competitor's links were not adopted as verified publisher sources.

**Scope:** Code, tests, maintenance notes and research log only. No live catalogue verification, offer timestamp, database, push or deployment changed. No challenged Epic product or GraphQL route was retried.

**Commit message:** `Validate Epic announcement prices and promotion timestamps`

## 2026-12-04 · 38 · Help players confirm that a claimed game belongs to their account

**Finding and official evidence:** The generic Epic instruction asked users to confirm a game in their Epic Games Store library without explaining where that library is. Epic's [website-library help article](https://www.epicgames.com/help/c-32735058/c-31292734/a19747728) explicitly says the library is available in the Launcher, not on the website. Its [ownership troubleshooting article](https://www.epicgames.com/help/c-32735058/c-37477814/a20951084) directs users to account transactions to check a completed purchase. These pages were reviewed at approximately **2026-12-03 19:44–19:49 UTC**. The [receipt article](https://www.epicgames.com/help/c-41804731/c-32596660/a14263843) supplies the official transactions destination and distinguishes weekly giveaway receipts from permanently free items; the shared claim template should not promise an email for every independently reviewed promotion.

**Changes:** In the third claim step, link **Epic Games transactions** and identify the alternative **Epic Games Launcher library**. Link **GOG library** to the same official account destination already used in the site's GOG guide. Retain Steam's library wording, the three-step flow, and the existing rule that claim instructions only appear for verified current keeps. Make inline links visibly underlined, retain their keyboard outline, and use a smaller outline offset so it does not crowd adjacent words. Update the stylesheet cache key.

**Validation:** All **268 existing tests**, the build and diff checks passed. Actual Chrome checked both current game guides at **1440px, 768px, 390px and 320px**, each at 100% and 200% root text: **16 layout cases**, with the correct destinations, three steps, one primary claim action and visible keyboard focus. Ended and trial controls showed no claim guide; evidence-expiry rendering removed both confirmation links. After inspecting screenshots, the final focus-offset adjustment was rebuilt and checked again at desktop/mobile widths and both text sizes. Final screenshots were inspected; no page errors or horizontal overflow occurred. No test was added just to mirror this copy/style change.

**Scope:** Rendering, styling and this log only. Official support sources and link destinations were checked, but authenticated account pages and the checkout flow were not tested. No login, game claim, download, source-verification renewal, catalogue/database change, push or deployment occurred.

**Commit message:** `Clarify where players can confirm claimed games`

## 2026-12-04 · 39 · Add official game previews and describe storefront content accurately

**Research and scope:** FreeToKeep's video section suggested a useful way to supplement the existing game descriptions. Each adopted destination was traced independently to an official source. [Iceberg's Strange Antiquities launch announcement](https://iceberg-interactive.prezly.com/strange-antiquities-opens-its-doors-to-all-aspiring-thaumaturges-out-now-on-steam-egs-and-switch) returned HTTP 200 at **2026-12-03 19:55:24.816 UTC** and links the launch trailer to `x5SmaoTT8r8`. The [Bad Viking developer site](https://www.badviking.com/) independently links the same video from its Strange Antiquities section. [GOG's product video response](https://api.gog.com/products/1438770870?expand=videos) returned HTTP 200 at **19:54:24.417 UTC**, with the correct Overclocked identity and video `Ed4Aa8Entdk`; YouTube oEmbed confirmed the matching title and GOG author at **19:54:45.262 UTC**. These checks establish official referring sources and video identities, not a complete playback review or new giveaway verification.

**Changes:**

- Add one **Watch the official trailer on YouTube** link beneath each of the two games' synopses. Keep the existing text and store requirements. Record the product-specific source and review date separately from campaign evidence, and retain the useful introduction link after the giveaway ends.
- Use an ordinary external link with a comfortably sized target and visible focus. Its accessible name starts with the full visible wording and adds the game title. Do not embed a player, request video metadata from visitors' browsers, copy a competitor's media, or publish video structured data.
- Revise the Steam and Epic store descriptions. Steam invites readers to check whether a keep offer is available; Epic describes both announced offers and mystery reveal dates. This avoids implying that an empty Steam page contains current claim links or that Epic's unnamed next game has already been identified. Preserve the approved visible heading and shared introduction.

**SEO basis:** [Google's snippet documentation](https://developers.google.com/search/docs/appearance/snippet), reviewed in this round, recommends relevant descriptions that accurately summarize each page. Google may derive a different snippet from page content; this copy update does not establish an indexing, ranking or traffic improvement.

**Validation:** All **268 existing tests**, the build and diff checks passed. Final actual Chrome checks covered both trailer links at **1440px, 768px, 390px and 320px**, with normal and 200% root text: **16 layout cases**. They verified one correct destination per game, accessible visible-name matching, target height, focus, no overflow, one primary claim action and no iframe/video element. No YouTube, image-thumbnail or video-host request was made while loading these pages. Desktop/mobile screenshots were inspected and link spacing was adjusted before the final run. All four storefronts kept their visible heading/introduction, Steam remained empty, both new descriptions matched Open Graph output, and no storefront gained a trailer link. Separate expired-time renders retained the trailers without restoring claim guides or actions; an unprofiled game's detail had no invented video. No page errors occurred. No persistent tests were added for this editorial change.

**Scope:** Editorial game profiles, rendering, small link styling, maintenance notes and this log. No source-verification timestamp, catalogue, database, push or deployment changed.

**Commit message:** `Add official game trailers and refine storefront descriptions`

## 2026-12-04 · 40 · Review a new Steam free weekend without adding it to keeps

**Live source check:** The scheduled-style local refresh began at **2026-12-03 20:01:08.593 UTC** and received **ten HTTP 200 responses**, with all three stores healthy. The additional Steam inspection discovered **Starship Troopers: Extermination** (app 1268750) as one pending candidate. The existing current keeps remain Strange Antiquities and Overclocked. GOG's live response now records the independently introduced `sourceOfferId`; its existing campaign ID, first-verification start, deadline and single history entry remain intact. The automatic refresh did not renew Arkheron's publisher evidence or the separately timed player-review counts.

**Editorial review:** The saved [official Steam page](https://store.steampowered.com/app/1268750/?cc=US&l=english), observed at **20:01:12.251 UTC**, and [appdetails response](https://store.steampowered.com/api/appdetails?appids=1268750&cc=US&l=english), observed at **20:01:12.770 UTC**, identify a paid base game with a temporary free weekend. Its license window and announcement prose agree on **December 3, 18:00 UTC through December 7, 18:00 UTC**. The paid sale ends on December 10; a generic announcement-event timestamp also differs from the actual access terms. Neither replaces the explicit free-weekend boundary. No free-to-keep entitlement was found.

**Changes:** Approve the verified candidate as a **trial**, using the existing command's fresh official recheck at **20:04:38.520 UTC**. Add an original synopsis and a short audience recommendation based on the official cooperative combat/base-defense description. Retain the sourced Windows, co-op, memory and storage fields. Use the full-resolution gameplay screenshot explicitly supplied by appdetails for the detail hero, instead of enlarging the small store header. Keep the record in the secondary trial archive and its own detail URL; it does not enter the homepage/current Steam keeps or RSS. The candidate queue is empty after approval.

**Validation:** **30 catalogue, feed, game-info and detail-fact tests** and the build passed. Actual Chrome checked the new detail and its Steam-trial breadcrumb journey at **1440px, 768px, 390px and 320px**. It has one play action, no claim guide, a Free Trial title, the correct dated history and sourced requirements. The hero and recommendation images loaded, keyboard focus remained visible, and no horizontal overflow or page error occurred. Final desktop/mobile screenshots were inspected. The first full-page captures preceded some below-the-fold lazy images; the final capture explicitly scrolled and waited for all displayed artwork. Homepage claims and RSS remain **two**, and the sitemap now contains **17 URLs**, including the new trial detail. No game was installed or launched.

**Scope:** Reviewed local catalogue data and this log only. Raw responses and the before/after check report are saved under the ignored runtime directory. The catalogue has 11 campaign records; no second GOG window was invented. No local database overwrite, remote D1 write, push or deployment occurred.

**Commit message:** `Review the Starship Troopers free weekend separately from keeps`

## 2026-12-04 · 41 · Keep temporary catalogue outages distinct from missing pages

**Reproduced defect:** An independent route audit found that a game present only in the saved database returned HTTP 200 normally, then **404 with noindex** when the database read failed and the Worker silently fell back to the older bundled catalogue. The sitemap simultaneously returned a successful but incomplete seed list. This was reproduced with an in-memory database fixture, not observed as a production outage. Normal route status, canonicalization, current-offer expiry and uncached responses otherwise passed the audit.

**Changes:**

- Record whether the catalogue read failed, independently of the catalogue's store-refresh health. Return **503**, `Cache-Control: no-store` and `Retry-After: 60` for catalogue-dependent GET/HEAD requests during a read/decoding failure. Keep the existing usable seed HTML where available, including its original evidence and source warnings, but do not present it as a successful current database response. A visible saved-copy notice explains that recent offers or changes may be missing; independent review identified this missing qualification on archive/detail pages.
- For a game missing from that fallback, show a branded temporary-unavailability page with a same-page **Try again** link. Do not invent its identity, emit game/canonical metadata, leak internal errors, or send a removal/noindex instruction. A normal, readable catalogue still returns a genuine 404 for a missing game.
- Return a small error rather than replacement data for the public API, RSS, sitemap and legacy calendar endpoint. Keep the API error JSON and the other errors plain text. Preserve empty HEAD bodies and matching status/headers.
- Keep static assets, robots, the verification guide, redirects and independently invalid routes available without storage. Validate an unsupported RSS store before reading the database. A readable catalogue whose store refresh failed still returns 200; a readable empty catalogue and a database without a saved row retain their established meanings.

**SEO basis:** [Google's HTTP status documentation](https://developers.google.com/crawling/docs/troubleshooting/http-status-codes), reviewed in this round, distinguishes missing-content 4xx responses from temporary server errors. Persistent server errors can still lead to removal; this change supplies the correct temporary-failure signal and is not a substitute for operational recovery or monitoring.

**Validation:** Six new behavior tests yielded **four failures and two passes** against the fixed pre-change `8c999ee` Worker, then **six passes** with the fix. They cover the database-only page's **200 → 503 → 200** sequence, thrown reads and JSON decoding errors, every dependent route's GET/HEAD behavior, absent fallback exports, static-route independence, failed-source versus failed-storage distinction, and normal missing/empty/initial states. All **274 tests**, the build and diff checks passed.

Actual Chrome exercised the unavailable page and native keyboard retry at **1440px, 768px, 390px and 320px**, including normal and 200% root text: **four recovery journeys and eight layouts**. Correct status/retry headers, visible focus, no overflow, no private diagnostic text, no game claim metadata, and restoration of the original game/play action were verified. A further **12 saved-copy page checks and 24 text-layout cases** covered the homepage, a filtered empty GOG archive and a known game detail at the same widths. The notice appears exactly once only during storage failure; source-refresh failures and normal reads do not show it. Desktop/mobile error and saved-copy screenshots were inspected. All fixtures stayed in memory/browser routing, with no local database modification. Final ordinary-page checks retained **17 successful GET/HEAD page pairs**, real 404/noindex for an absent game, **two homepage claims** and **two RSS items**.

**Scope:** HTTP handling, the temporary error-page renderer, six regressions, maintenance notes and this log. Existing page design and source-refresh rules remain intact. No database mutation, remote request for this fault simulation, push or deployment occurred.

**Commit message:** `Return retryable responses when catalogue storage is unavailable`

## 2026-12-04 · 42 · Give ordinary giveaway cards useful game-selection context

**Finding and comparison:** The first homepage game had an audience/gameplay recommendation, but the second current keep and the alternatives on game details showed only title and offer terms. [GamerPower's homepage](https://www.gamerpower.com/), read successfully at **2026-12-03 20:16:38 UTC**, includes short gameplay descriptions alongside its offer types and deadlines. The useful gap here was selection context, not another set of store/eligibility badges. GG.deals returned 403 to the ordinary read and was not pursued or used as necessary evidence.

**Change:** Reuse each game's existing reviewed editorial recommendation on ordinary current-keep cards as well as the featured card. Keep the established three-line preview, claim-first ordering and full-detail link. Unreviewed secondary cards remain without a recommendation instead of acquiring the featured card's raw store-description/generic-audience fallback. The complete recommendation stays available on the game's detail page; no sentence-splitting rule or extra metadata field was introduced.

**Validation:** All **274 existing tests**, the build and diff checks passed. Actual Chrome checked the homepage, an ended game and a current trial's alternative cards at **1440px, 768px, 390px and 320px**, with normal and 200% root text: **12 journeys and 48 card layouts**. Recommendations stayed within their cards, detail links remained below the previews with visible focus, native keyboard navigation reached the correct full description, and artwork loaded without page errors or horizontal overflow. Desktop/mobile card screenshots were inspected. An isolated unreviewed-game rendering omitted both its raw synopsis and generic audience fallback from the ordinary card. No persistent test was added for this presentation change.

**Scope:** One rendering condition and this log only. Existing wording, page design, offer classification, source observations, catalogue/database, and remote state are unchanged. This gives visitors more information to compare; no conversion or search-ranking improvement has been measured.

**Commit message:** `Show reviewed game recommendations on ordinary giveaway cards`

## 2026-12-04 · 43 · Select official full-size artwork for newly recorded Steam games

**Observed problem:** New Steam proposals saved only the product header, so their detail artwork could enlarge a **460×215** image to a **600px-wide** panel. Round 40 manually supplied a larger Starship Troopers screenshot; the next automatically recorded game would still inherit the small-header behavior. Both the Starship Troopers and Fallout 76 responses already captured during the **2026-12-03 20:01 UTC** official check contain full-size screenshot URLs. Direct Chrome inspection confirmed that each first screenshot is a **1920×1080** game scene suitable as a default preview. The existing hand-picked Fallout artwork remains the preferred saved choice.

**Changes:**

- Read the first usable `screenshots[].path_full` from the appdetails response already required by offer verification. Require HTTPS, a supported Steam image host, no credentials/nondefault port, and an exact matching app ID in the product path. Support both current hash-directory and direct screenshot paths; retain the supplied URL/query without inventing dimensions or making another verification request.
- Carry the optional `hero` through new candidates, approval and automatic publication. Fill it on an existing store campaign only if the field is absent; preserve all explicit choices, including empty overrides. Keep header images for ordinary cards/history and retain publisher/store campaign separation.
- If the screenshot field or destination is unusable, omit the optional hero and keep the current header fallback. Artwork does not authorize a giveaway, alter its category/window, or turn incomplete image metadata into a failed offer check. Runtime CDN image errors remain outside this metadata fallback.

**Validation:** Offline before/after replays of the two captured official products added **only the hero field** to newly approved events, with the same two verification requests per game. Additional replay cases preserved existing artwork and editorial text, filled an absent hero, retained explicit empty values, skipped unusable/cross-product destinations, and passed the selected image through review and automatic-publication paths. None of these fixture observations were written into the real catalogue or used to renew a source check. Independent review found no issue in the selection, preservation or publisher-isolation paths.

All **274 existing tests**, the build and diff checks passed. Actual Chrome rendered both replayed games at **1440px, 768px, 390px and 320px**, plus desktop small-header comparisons: **10 visual cases**. It measured the original 460px and new 1920px image widths, checked loaded artwork, correct trial actions and no overflow or page errors, and produced desktop/mobile screenshots for inspection. The viewport-width field in the temporary report was given its own name so image width could not overwrite it. No persistent tests were added for this optional artwork improvement.

**Scope:** Steam metadata selection, maintenance notes and this log only. Existing catalogue artwork, verification timestamps, local database and deployed state are unchanged. No push or deployment occurred.

**Commit message:** `Use official full-size screenshots for new Steam game artwork`

## 2026-12-04 · 44 · Reduce screenshot bytes where a verified smaller source is sufficient

**Measured evidence:** The official full/thumbnail pairs in the previously captured [Fallout 76 metadata](https://store.steampowered.com/api/appdetails?appids=1151340&cc=US&l=english) and [Starship Troopers metadata](https://store.steampowered.com/api/appdetails?appids=1268750&cc=US&l=english) were checked with one HEAD request per asset at **2026-12-03 20:31:36.155–.280 UTC**. All four returned HTTP 200 and `image/jpeg`, without redirects or content encoding. Fallout's full screenshot is **622,866 bytes**, versus **83,153 bytes** for its thumbnail; Starship's is **488,019 versus 64,805 bytes**. Chrome confirmed 1920px full-image widths and 600px thumbnail widths. Starship's thumbnail is actually 600×337 despite its `600x338` filename, so filenames alone are not treated as measured pixel dimensions.

**Change:** Record only these two explicitly verified pairs in `src/artwork.mjs`, bound to the exact original URL including its version query. Use native `picture`/`source` selection up to 680px wide, with the measured 600w and 1920w candidates and the existing page-width calculation. Keep the complete image outside that range because desktop panels may crop more heavily. Existing priorities, alt text and picture framing remain in place. Manual/changed or unreviewed images retain the full-image behavior; the existing local Fallout hero is not replaced. No catalogue field or guessed CDN URL was added. [MDN's picture documentation](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/picture) supports this media-qualified source selection with an `img` fallback.

**Validation:** All **274 existing tests**, the build and diff checks passed. Actual Chrome checked **20 fresh page scenarios**, covering both pairs at 320/390px with 1×/2×/3× pixel-density cases, the 680/681px boundary, and 768/1440px wider layouts. Starship used the actual current catalogue; Fallout's candidate screenshot stayed in a browser-only fixture. In **six scenarios** the browser chose the thumbnail; higher-density/wider cases chose the full source. Each initial load requested only the selected asset. Two narrow-to-desktop resizes upgraded to the full image as expected. No horizontal overflow, broken play action or page error occurred; desktop/mobile screenshots were inspected.

The current Starship page used **64,805 bytes instead of 488,019** for its main image in eligible narrow-screen cases, a **423,214-byte (86.72%)** asset reduction. This is not a measured whole-page load-time or LCP improvement and does not apply to every phone. Independent review and direct controls confirmed full-image OG/VideoGame metadata, exact-URL fallback when artwork changes, unchanged local artwork, and byte-identical GOG detail output. No persistent tests were added for these reviewed presentation profiles.

**Scope:** Two reviewed image profiles, their rendering helper, maintenance notes and this log. Catalogue records, offer evidence, database and source request counts are unchanged. No push or deployment occurred.

**Commit message:** `Serve verified smaller Steam screenshots on narrow screens`

## 2026-12-04 · 45 · Find archived games despite ordinary title punctuation differences

**Reproduced problem:** The archive returned zero matches for `Asleep Act 1`, `IL-2 Sturmovik Battle of Stalingrad` and `Bread & Fred`, although all three games were recorded. Search compared only lowercased exact substrings, so omitted colons and the ampersand/word difference blocked discovery. Separately, the Steam trial archive could visibly show current Fallout 76 while the search below said no archived games matched it; the input did not clearly say it searched only ended offers.

**Changes:** Normalize only the strings used for matching: Unicode compatibility forms, English lowercase, `&` as `and`, and punctuation/repeated spaces as word separators. Retain continuous-substring matching, the original displayed game names, entered query and existing history restoration. Label the field **Search ended offers**, and align the visible and screen-reader zero-result messages with that scope. Update the browser script version so a cached old script cannot retain the earlier behavior. Current trials, store/type filters and recorded offers retain their existing meaning.

**Competitor check:** [FreeToKeep's homepage](https://freetokeep.gg/) and [Steam](https://freetokeep.gg/steam), [Epic](https://freetokeep.gg/epic) and [GOG](https://freetokeep.gg/gog) pages returned HTTP 200 at **2026-12-03 20:49:28 UTC**. No newly verified in-scope keep was established. MAFIA HOTEL reappeared on its homepage but remains unsupported by complete official US evidence here; mobile and Prime entries remain outside this catalogue. Its [archive](https://freetokeep.gg/free-games), [history search](https://freetokeep.gg/history) and [Bread & Fred detail](https://freetokeep.gg/game/bread-and-fred) were read at **20:49:46 UTC**. Month navigation and pagination suit its much larger archive; this review did not justify adding them to our current records. These third-party reads did not renew any official offer observation.

**Validation:** Two new behavior tests failed against the unchanged pre-fix browser script, then passed with the correction. They cover the actual missed titles, repeated spaces, preservation of the input/display strings, and the unchanged rule that missing intermediate words do not match. All **276 tests**, the build and diff checks passed.

Actual Chrome reproduced **three zero-result searches before the fix**, then found the correct record in all **12 ordinary-query checks** across **1440px, 768px, 390px and 320px**. Each width also checked a full-width colon/repeated-space query, keyboard navigation into the matching detail and Back restoration, and a current Fallout 76 search that correctly finds no ended offer while retaining the current trial list. Scope labels, live-region text, unchanged URL, and layouts at normal/200% root text passed without horizontal overflow or page errors. Desktop/mobile screenshots were inspected. A temporary browser assertion was corrected to read the zero-result paragraph directly instead of assuming a particular number of layout-generated newlines. Independent review found no change to query privacy, display names or search scope.

**Scope:** Archive matching and its explanatory labels, two regressions, maintenance notes and this log. No catalogue/source timestamps, database, remote state, page design or SEO routes changed. No push or deployment occurred.

**Commit message:** `Match common title variations in archive search`

## 2026-12-04 · 46 · Show GOG's listed languages within the correct game version

**Evidence and change:** Both current keeps already had functioning platform, play-mode and minimum-requirement details, including the reviewed legacy profiles. The additional useful information in [Overclocked's official GOG product response](https://api.gog.com/products/1438770870?locale=en-US&expand=description) was its `languages` mapping. The saved **20:01:12.297 UTC** response listed Deutsch, English, español, français, italiano, polski and русский. Capture those original names as optional `facts.languages` during the existing product request and show **Languages listed by GOG** within that version's details. Preserve names as text, remove duplicate/empty/unusable values, and allow normal wrapping. The source does not distinguish interface, subtitle or audio support; the page makes no such assertion.

Language evidence shares the product facts' source and observation time. Missing or unusable language metadata omits the row while preserving other valid facts and giveaway eligibility. A newer empty capture does not revive older language information. Other store editions do not borrow the GOG list, and no new curated fallback, browser request, API request or structured-data claim was added.

**Official refresh:** A real local catalogue check started at **2026-12-03 21:00:58.323 UTC** and completed with **11 HTTP 200 responses**, all three stores healthy and no pending Steam candidates. The GOG product response at **21:01:02.124 UTC** confirmed the same seven names and supplied the saved observation. The catalogue still contains **11 campaign records**; homepage/RSS coverage remains **two current keeps**: Strange Antiquities on Epic and Overclocked on GOG. Offer deadlines and the December 10 Epic mystery reveal are unchanged. The normal metadata pass also obtained Starship Troopers' Steam-purchase review aggregate: **24,073 positive / 29,844 total**, displayed as **81% positive**. This trial remains separate from current keeps. Its existing recommendation, artwork and detail URL were preserved; explicit store/product/slug fields were normalized on its first full refresh. Arkheron's independently reviewed publisher record stayed byte-for-byte unchanged.

**Coverage research:** Read-only official Steam search requests between **20:55:46 and 20:56:32 UTC** returned HTTP 200. [Discounted zero-price results](https://store.steampowered.com/search/?specials=1&maxprice=free&cc=us&l=english) contained two packs; adding the [Games filter](https://store.steampowered.com/search/?specials=1&maxprice=free&category1=998&cc=us&l=english) returned zero results. The ordinary free-games control returned permanent free-to-play products. Search rows supplied prices and IDs, but not the permanent-license evidence or claim deadline needed here. [Steamworks' Free to Keep](https://partner.steamgames.com/doc/marketing/discounts/freetokeep?language=english) and [Free Weekends](https://partner.steamgames.com/doc/marketing/discounts/freeweekends?language=english) documentation retain the distinction between permanent and temporary packages. This check found no additional complete-game keep, so no third automatic discovery source was added.

**Validation:** An offline before/after replay of the three saved GOG responses added **only `facts.languages`**, with the same three requests. Six absent/malformed language controls retained the prior offer and other facts; a mixed input retained usable unique names. Rendering retained descriptive language history after expiry without a claim action, rejected foreign/future facts, and kept this field off home/store cards. Independent review also checked that newer empty facts do not restore old languages or clear independently observed requirements. No replay or simulated observation was written to the live catalogue.

All **276 existing tests**, the build and diff checks passed. Actual Chrome checked the saved GOG detail at **1440px, 768px, 390px and 320px**, including **eight normal/200% text layouts**, the original seven names, the correct source link and visible keyboard focus. **16 control page visits** kept the language row off the homepage, Epic store page, Epic game and Steam trial. There were no page errors or horizontal overflows; desktop/mobile screenshots were inspected. Direct post-refresh checks preserved all **11 game paths**, **two homepage claim actions**, **two RSS entries**, **17 sitemap URLs** and the trial's play action/review scope. No persistent test was added for this optional detail enrichment.

**Update-chain audit:** Independent in-memory replays confirmed that approval immediately retains new-game artwork/facts/requirements, later refreshes fill optional reviews, and partial Epic/review failures retain independently successful Steam/GOG updates. The existing locked CLI writes partial results before reporting its failure. This audit found no new defect requiring another workflow change.

**Scope:** Optional GOG language collection/rendering, actual local source observations, maintenance notes and this log. The preview database was not overwritten. No push or deployment occurred.

**Commit message:** `Show GOG language listings in game details`

## 2026-12-04 · 47 · Explain what an ended offer means for a player's library

**Finding:** All six ended game pages identified the closed promotion and its date, but their visible status did not answer whether someone who participated still had a permanent copy. The current two historical keeps and four historical trials need different answers. An independent content review also found that the verification guide's broad hourly-check wording did not clearly distinguish automatically checked store offers from publisher-specific trials such as Arkheron.

**Changes:** Add one concise paragraph only to an ended offer's existing status block. For a keep, make the result conditional on having claimed during that giveaway: the game stays in the player's library and can be installed later. For a trial, explain that this promotion provided temporary access without granting a permanent copy. Retain the dated end statement, history action, current-giveaway route and alternatives. Do not make either claim for an announcement whose availability was never verified, an upcoming offer or an offer awaiting confirmation.

The verification guide now explicitly describes **automatic store checks** as hourly and says publisher-specific Steam trials are reviewed separately against their announcement and access instructions. It does not imply that the normal store pass renews manual publisher evidence. This is a description of the existing workflow, not a new checking or publishing rule.

**Basis:** [Steamworks' Free to Keep documentation](https://partner.steamgames.com/doc/marketing/discounts/freetokeep?language=english), [Free Weekends documentation](https://partner.steamgames.com/doc/marketing/discounts/freeweekends?language=english), and the [Epic Games Store FAQ](https://www.epicgames.com/site/epic-games-store-faq?lang=en-US) were reviewed in this round. They distinguish a claimed permanent license from temporary trial access. The copy does not assume that the visitor participated or claim that an unrelated purchased license is removed.

**Validation:** All **276 existing tests**, the build and diff checks passed. Actual Chrome checked all **six ended games at 1440px, 768px, 390px and 320px**: **24 journeys and 48 normal/200% text layouts**. Each retained its exact recorded deadline, had no old-offer claim/play action or claiming guide, and still showed the two current keep alternatives. History links kept visible keyboard focus, and no horizontal overflow or page errors occurred. Desktop/mobile hero screenshots were inspected. The verification page also passed **eight text layouts**.

An additional **24 in-memory render controls** covered current, upcoming, stale and unverified-ended announcements across three stores and both offer types; none acquired the new ended-result paragraph. Independent review confirmed the conditional ownership wording and distinction between automatic and publisher checks. No new persistent test was added merely to repeat these sentences, and no test fixture was written into the catalogue.

**Scope:** Detail-status and verification-guide copy plus this log. Catalogue observations, source requests for offers, database, styles, routes and existing page design remain unchanged. No push or deployment occurred.

**Commit message:** `Explain library access after giveaways and trials end`

## 2026-12-04 · 48 · Replace generic current-game excerpts with original, sourced descriptions

**Finding and sources:** Overclocked's automatic store excerpt described a storm and the theme of violence without explaining the player's role or interaction. Strange Antiquities' excerpt repeated broad references to mysteries while omitting the antiques-shop setting. The [official GOG product response](https://api.gog.com/products/1438770870?locale=en-US&expand=description), captured at **2026-12-03 21:01:02.124 UTC** and reviewed from that saved response here, supports David McNamara's investigation of patients with missing memories, location exploration and icon-driven dialogue. The [Strange Antiquities publisher launch article](https://iceberg-interactive.prezly.com/strange-antiquities-opens-its-doors-to-all-aspiring-thaumaturges-out-now-on-steam-egs-and-switch), read at **21:12:05 UTC**, supports the Undermere shop, apprentice role, unusual relics, puzzles and branching narrative. This content review did not reverify either giveaway.

**Changes:** Write short original About descriptions for these two current keeps. Extend the existing evergreen-summary lookup into three exact store/product entries, retaining Arkheron's original text and sources. The visible About section and `VideoGame.description` already use the same helper, so both receive the reviewed copy. Unknown products keep their own supplied summaries. The catalogue continues to retain raw source descriptions; replacing those raw excerpts during a normal refresh cannot replace the product's editorial description. Review links and observation dates accompany the entries.

An independent read-through identified duplicated reference-book detail between Strange Antiquities' initial rewrite and its existing recommendation. Shorten the About copy to the shop role, relics and branching mystery; keep the detailed identification/audience advice in **Why play it**. Overclocked's new background and interactions complement its existing audience and multiple-perspective recommendation. Neither description contains offer dates, claim instructions or a claim of hands-on play.

**Validation:** At a fixed render time, a whole-catalogue comparison found exactly **two changed game pages**, each with only its visible synopsis and matching structured description changed. The other **nine game pages**, including Arkheron, and the homepage were byte-for-byte identical. In-memory controls retained the reviewed text after replacing a raw store excerpt or changing campaign ID, rejected title-only/foreign-store/unknown-product matches, and retained useful descriptions after a promotion ended. No raw catalogue record or observation was rewritten for this editorial change.

All **276 existing tests**, the build and diff checks passed. Actual Chrome checked both current game pages at **1440px, 768px, 390px and 320px**: **eight journeys and 16 normal/200% text layouts**. The final copy, original recommendation, one correct claim action/guide, official trailer link and keyboard focus were verified without page errors or horizontal overflow. Layout checks and the fixed-time comparison were rerun after the final wording refinement; desktop/mobile screenshots were inspected. No persistent tests were added to mirror the prose. This improves the specificity and originality of the content; search-ranking or conversion changes have not been measured.

**Scope:** Reviewed summary selection/text, maintenance notes and this log. Campaign metadata, verification dates, catalogue/database, page design and public routes were not changed. No push or deployment occurred.

**Commit message:** `Write original gameplay summaries for current giveaways`

## 2026-12-04 · 49 · Make RSS subscription steps usable from the existing control

**Observed problem:** Following the homepage or Steam page's RSS link in Chrome opened raw XML without an explanation of how to subscribe. Both feeds were correct—the homepage had two items and Steam had none—but opening the file did not add it to a reader. This is especially relevant to the earlier user questions about RSS and feed readers. A separate feed audit found that every store-specific channel's website link pointed to the all-store homepage, losing the selected store when a reader opened the website.

**Changes:** Turn the existing RSS control into a native disclosure with a short reader explanation, a labelled absolute feed URL, an optional **Copy URL** button and an explicit **Open feed file** link. Keep the selected store in both the displayed/copied address and the feed's channel website link. Explain that the feed contains current free-to-keep offers and can be added even while empty. The panel expands below the store controls in normal page flow; it does not cover game cards. Update the CSS/script versions for the new behavior.

Copying is an explicit button action. Report success only after `Clipboard.writeText()` resolves; on refusal, select the full address and offer manual-copy instructions. Browsers without that API hide the copy button but retain the address and file link. Native `details` works without JavaScript. Independent browser review found that the original empty-home fragment only focused the closed summary; target the existing URL field inside the disclosure so Chrome also opens it natively. The enhanced link opens the same panel and focuses its summary. No clipboard reads, reader accounts, notification service or new page route were introduced. The existing XML endpoints and `rel=alternate` discovery remain available.

**Implementation basis:** [MDN's details reference](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/details) describes the native disclosure and summary, while [Clipboard.writeText](https://developer.mozilla.org/en-US/docs/Web/API/Clipboard/writeText) documents its secure-context requirement, promise result and possible refusal. The manual-copy path handles those availability/permission limits without claiming that a browser file visit created a subscription.

**Validation:** One new channel-navigation regression failed against the unchanged previous feed implementation, then passed with the fix; the feed file's **three tests** passed. It covers all three stores, normalized filter strings, empty feeds, their correct channel website links, unchanged self URLs and unchanged game-item destinations. All **277 tests**, the build and diff checks passed.

Actual Chrome checked the homepage and all three store pages at **1440px, 768px, 390px and 320px**: **16 journeys and 32 normal/200% text layouts**. Native keyboard opening/closing, focus visibility, the correct scoped address, copy feedback and the panel's position above the cards passed without tab overlap, horizontal overflow or page errors. Current claim counts remained **2 / 0 / 1 / 1**, and each feed's actual item count and channel URL matched its scope. Desktop/mobile expanded-panel screenshots were inspected.

Separate browser controls covered clipboard refusal, an absent API, query-string exclusion, JavaScript-disabled disclosures/raw-feed links, and the empty-home action. After the fragment correction, **four desktop/mobile empty-home journeys** passed with JavaScript both enabled and disabled, including native focus on the URL. Clipboard calls were intercepted in isolated browser contexts to check their requested value and resolve/reject behavior; no system clipboard or external reader subscription was altered. Empty catalogues stayed in browser-only fixtures. No persistent test was added merely to mirror the UI wording.

**Scope:** RSS disclosure styling/rendering, its progressive enhancement, channel navigation, one regression, maintenance notes and this log. Offer observations, catalogue/database, fixed masthead copy and deployment state were unchanged. No push or deployment occurred.

**Commit message:** `Explain RSS subscriptions and preserve store context`

## 2026-12-04 · 50 · Make RSS useful for choosing a game

**Research and change:** Read [FreeToKeep's homepage](https://freetokeep.gg/) at **2026-12-03 21:40:19 UTC**, followed its actual [feed directory](https://freetokeep.gg/feeds) and [aggregate feed](https://freetokeep.gg/feed.xml) at **21:40:41**, and checked the linked Epic PC and trial feeds at **21:41:01**; all returned HTTP 200. Its item descriptions give store/type/price/deadline terms, but no gameplay recommendation. Our descriptions previously gave only store, US scope and deadline. Append the same short, reviewed audience/gameplay recommendation already used by the site, after the claim terms. Strange Antiquities now explains observation and deduction; Overclocked describes its story-led point-and-click investigation. Games without a reviewed recommendation retain their original brief entry; raw source summaries are not substituted.

**Reader compatibility:** The [RSS Best Practices Profile](https://www.rssboard.org/rss-profile#data-types-characterdata) treats item descriptions as HTML after XML decoding, and its [encoding examples](https://www.rssboard.org/rss-encoding-examples) demonstrate encoding literal angle brackets through both layers. Encode the complete plain-text item description accordingly. Independent review also confirmed that current [Miniflux source](https://github.com/miniflux/v2/blob/main/internal/reader/rss/adapter.go) passes descriptions into HTML processing. Titles, channel descriptions, links and GUIDs retain their existing encoding. This was a source review and local parsing check, not an external reader subscription.

**Validation:** At one fixed time, Chrome parsed before/after XML for all four scopes plus an unreviewed game and a literal-symbol control. Only item descriptions changed; other elements, activity identities and publication dates stayed intact. Rendering the decoded descriptions as HTML preserved the original editorial text, including literal `&` and `<symbols>`, without creating child elements. Empty Steam and unreviewed-game feeds remained byte-for-byte identical. The restarted preview returned valid RSS for all four real HTTP endpoints with **2 / 0 / 1 / 1** items, correct channel links and the reviewed recommendation after the deadline. All **277 tests**, the build and diff checks passed. No persistent test was added merely to mirror the recommendation prose.

**Coverage and scope:** The competitor check found no additional eligible PC keep. Its aggregate feed still listed MAFIA HOTEL while the Epic PC feed did not; this disagreement supplies no official US eligibility evidence. No catalogue observations were renewed or source records added. The change is limited to RSS descriptions, maintenance notes and this log; no page design, database, remote state, push or deployment changed.

**Commit message:** `Include reviewed gameplay recommendations in RSS`

## 2026-12-04 · 51 · Connect the Steam trial explanation to its existing list

**Finding and change:** The Steam page's Free Weekend answer explained temporary access and linked to Valve documentation, but offered no direct path to the site's Steam trial list. Its archive link instead opened past keep offers. Add one native **Browse Steam free trials** link within that existing folded answer to `/archive/?type=trial&store=steam`. The destination currently lists Fallout 76, Arkheron and Starship Troopers: Extermination and retains trial history when nothing is current. The anchor does not promise that a trial is always available. Keep the current giveaway board, masthead, navigation and canonical archive URL unchanged.

This follows [Google's contextual internal-link guidance](https://developers.google.com/search/docs/crawling-indexing/links-crawlable#internal-links), reviewed in this round: use an ordinary anchor with a descriptive destination and relevant surrounding explanation. No new keyword page or structured-data claim was needed. The broader read-only audit found unique titles across the sitemap's **17 URLs**, matching canonical URLs when rendered for HTTPS, and VideoGame data on all **11 game pages**. No search-ranking improvement has been measured.

**Validation:** All **277 existing tests**, the build and diff checks passed. Chrome completed **eight keyboard journeys** at **1440px, 768px, 390px and 320px**, each with JavaScript enabled and disabled. The native answer opened, the link had visible focus, and Enter reached the correctly selected Steam/free-trials archive and its three current trials. **16 normal/200% text layouts** had no horizontal overflow or page errors; desktop/mobile screenshots were inspected. No persistent test was added to mirror one anchor.

A separate read-only lifecycle audit passed **eight fixed-time in-memory scenarios** covering overlapping current keeps/trials and upcoming/ended offers, campaign expiry, verification expiry and an announced window reaching its start. Metadata and artwork followed the selected available record; announcements did not gain a claim action. No defect was found there and no lifecycle code changed.

**Scope:** One contextual link and this record. No catalogue timestamps, source refresh, database, styles, route additions, remote writes, push or deployment.

**Commit message:** `Link Steam trial guidance to the filtered archive`

## 2026-12-04 · 52 · Answer the sequel question and measure font-loading tradeoffs

**Content research and change:** Read [IndieGameBundles' temporarily-free category](https://www.indiegamebundles.com/category/free/temporarily-free/) at **2026-12-03 21:53:30 UTC**, then its Strange Antiquities and Overclocked articles at **21:53:44**; all returned HTTP 200. Its Strange Antiquities article raised a useful question not yet answered in our description: whether the earlier game is required. The [publisher's official game page](https://www.iceberg-games.com/games/strange-antiquities/), read successfully at **21:54:09**, explicitly says players need not have played Strange Horticulture. Add one original sentence to the existing About paragraph explaining that they can start here without it. The shared summary helper also supplies the same clarification to VideoGame.description. Record the new source alongside the existing launch-article citation; no new section or FAQ is needed.

The competitor category is an article stream, mixing ended promotions, subscription offers and external keys. It yielded no additional eligible direct-store keep. One article claimed I Missed the Apocalypse would become paid later, but its [official Steam page](https://store.steampowered.com/app/4901850/I_Missed_the_Apocalypse/?cc=us&l=english), read at **21:54:07 UTC**, currently identifies it as Free To Play. A future pricing claim does not establish a normally paid game temporarily free now. Do not import it. Existing GOG tags mostly repeat our gameplay explanation; its two source release-date fields have unclear differing meanings, so neither was presented as a release date.

**Separate loading experiment:** The current Worker bundle measured **779,633 bytes** uncompressed / **478,204 bytes** with local gzip, and the two font files total **59,376 bytes**. In six uncached Chrome Steam-page loads at 390px/1440px under simulated **150ms latency and 200,000 bytes/second download**, fonts were discovered after CSS and finished around 1.04–1.13 seconds. Layout shifts were small, around **0.0035 mobile / 0.0059 desktop**. Consulted [MDN's font-preload guidance](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Attributes/rel/preload) and [web.dev's font best practices](https://web.dev/articles/font-best-practices), including correct CORS matching and competition with other critical requests.

A temporary local server then compared unchanged HTML, display-font preload and both-font preload under the same conditions, alternating the three variants for **18 loads** total. Median first-contentful-paint times were **572 / 696 / 848ms mobile** and **580 / 688 / 844ms desktop**, respectively. Preloads advanced font completion and reduced the already-small layout shifts but delayed first visible content. Each variant still requested each font only once. **Do not adopt the preload change.** The experiment modified only temporary response HTML; repository markup, CSS and loading behavior were never changed. These are controlled local measurements, not production Core Web Vitals or a claim about every network/browser.

**Separate monitoring check:** Read-only fixed-time checks confirmed Arkheron's manual evidence changes from fresh to needs-review exactly at **2026-12-04 19:18:47.058 UTC**, even when automatic store health is independently healthy. Current store observations become operationally stale at **2026-12-04 00:00:58.323 UTC** without renewal. The manual audit CLI bases its exit code on the full summary, so the 100-item display limit cannot conceal a pending review. No monitoring defect was found and no monitoring code changed.

**Content validation:** At a fixed time, exactly one game's visible About and structured description changed. The other **10 game pages**, homepage, RSS and catalogue were byte-for-byte unchanged. All **277 tests**, the build and diff checks passed. Chrome checked the final detail at **1440px, 768px, 390px and 320px**, including **eight normal/200% text layouts**, its original recommendation, claim action, guide, trailer and visible keyboard focus. No page errors or horizontal overflow occurred; desktop/mobile screenshots were inspected. No persistent test was added to mirror the sentence.

**Scope:** One reviewed clarification, its source comment and this record. No giveaway observations were renewed, no database or remote state changed, and no push or deployment occurred.

**Commit message:** `Clarify that Strange Antiquities needs no prior game`

## 2026-12-04 · 53 · Show Steam account notices and explicit network requirements

**Observed access gap:** Fallout 76's description permits solo exploration, but its page did not show the separate Bethesda.net account or network requirements. Saved [official Steam HTML](https://store.steampowered.com/app/1151340/?cc=US&l=english) from **2026-12-03 21:01:00.809 UTC** explicitly identified the third-party account requirement; the corresponding [appdetails response](https://store.steampowered.com/api/appdetails?appids=1151340&cc=US&l=english) at **21:01:01.494** supplied `ext_user_account_notice` and a Network row within Windows minimum requirements. This distinction affects whether the visitor can actually play, rather than how the game is recommended.

**Changes:** Capture a supported plain-text account notice as `facts.thirdPartyAccount`, preserving the source's linking qualification, and extend the existing minimum-requirements parser to include an explicit Network row. Render **Third-party account** and the operating-system-specific **network requirement** inside the corresponding store version. Use the existing source/observation identity checks, value normalization and HTML escaping. Account-only facts and network-only requirement rows remain useful. Later absent values remove earlier notices; a failed request preserves the earlier capture. No account-registration instructions, subscription rule, always-online claim or offline-support inference is added. Fields are not propagated to another store edition, cards, RSS or structured game descriptions.

**Offline validation:** Replayed the two saved official requests for each of Fallout 76 and Starship Troopers at their original observation time, without writing a catalogue. Fallout gained only the account and network metadata; Starship was unchanged. Each still made the same two requests. Additional controls accepted account-only/network-only information and rejected foreign product sources. Independent review confirmed the complete capture → update → latest-version selection → rendering path and its existing failure/omission behavior.

Two new behavioral regressions failed before implementation and passed afterward. They cover capture followed by removal of source fields, stable offer identity/deadline, network-only rendering, escaped account text, cross-store separation and replacement of older campaign metadata. All **279 tests**, the build and diff checks passed.

**Actual source update:** The next due full check started at **2026-12-03 22:03:02.836 UTC**. Seven source requests returned HTTP 200: Steam discovery, Fallout 76/Starship store pages and metadata, and Epic's featured feed. Fallout's fresh product response at **22:03:06.557** confirmed both new fields. GOG's homepage-section request failed at **22:03:13.379** with `fetch failed`; record the failed attempt and preserve its **21:00:58.323** successful check, complete offer and facts unchanged. Do not renew its observation or treat an unavailable source as a withdrawal. Steam/Epic checks advanced, while Arkheron's independent publisher record and player-review captures stayed unchanged. No new candidates appeared; the **11 campaigns**, deadlines, game URLs and next Epic reveal remained the same.

**Browser validation:** After rebuilding/restarting the actual preview, Chrome checked Fallout's detail and a Starship omission control at **1440px, 768px, 390px and 320px**: **eight visits**, including **eight normal/200% text layouts** for the changed version block. The original account qualifier and network value, one trial action, matching source link and visible focus passed without page errors or horizontal overflow. Desktop/mobile screenshots were inspected. A temporary assertion was narrowed to the trial hero because the page correctly retains separate current-keep recommendations. The homepage still had **two keep actions and no trial action**, RSS **two items**, and the sitemap **17 URLs**. The real GOG source warning appeared while its still-fresh, independently retained giveaway remained available.

**Separate long-open-page audit:** Before the live update, two isolated Chrome/Worker scenarios verified an hourly reload into source failure and a verification-expiry reload into source failure. The former retained a still-fresh claim with a source warning; the latter removed the claim and showed awaiting confirmation. Each loaded exactly two documents without page errors or reload loops. These were in-memory fixtures, not source observations or database writes. No additional lifecycle defect was found.

**Scope:** Optional Steam detail metadata and rendering, two regressions, the real local source refresh, maintenance notes and this log. No local database overwrite, remote write, push or deployment occurred.

**Commit message:** `Show Steam account notices and network requirements`

## 2026-12-04 · 54 · Recover one source without rechecking every store

**Observed need:** The preceding full pass preserved GOG evidence correctly after `fetch failed`, but the local refresh command could only rerun every store. A single diagnostic request to the [GOG homepage configuration](https://sections.gog.com/v1/pages/2f?countryCode=US&locale=en-US&currencyCode=USD) succeeded at **2026-12-03 22:07:57.780 UTC**. That response alone did not reverify a giveaway or explain the earlier transport failure. It established that a complete GOG-only recovery was worth attempting, without repeating the successful Steam/Epic requests.

**Changes:** Add the optional local `--store steam|epic|gog` argument and the corresponding selected-store path in the existing catalogue refresher. Only selected source jobs run; targeted checks skip player-review requests. Success/error results describe that operation, not global source health. Update only its source diagnostics and verified evidence through the existing merge rules. Preserve the last full successful `catalog.checkedAt`, other store observations/health, unrelated announcements and player-review captures. GOG/Epic commands do not read or write the Steam candidate file; Steam retains its existing discovery/candidate workflow. CLI output uses the selected store's time. Reject invalid scope, scope plus approval, and non-Steam discovery before lock acquisition, catalogue I/O or network requests. Keep the existing shared lock and atomic file replacement. Default Worker/CLI full checks retain their prior behavior; no remote endpoint or D1 synchronization is added.

**Stable legacy URLs:** Independent review reproduced a compatibility edge after the first implementation: a selected store's title rename could move an unselected legacy edition's URL when only the selected record had a persisted slug. Preserve each legacy record's already-derived, pre-refresh `gameSlug` before applying source renames. This is the sole routing migration on unselected records; do not normalize their store/product fields or renew their metadata/evidence. Keep their order. The new regression covers two editions originally sharing one detail URL, a GOG rename, stable URLs for both editions, and immutable input. This avoids either silently breaking links or requiring an unnecessary full-source refresh to initialize routing.

**Automated validation:** The initial six core regressions produced **five failures and one passing default-mode control** against the original implementation. The final core suite has **seven passing tests**, including the rename regression. Seven additional CLI tests exercise the real command in isolated temporary directories with all HTTP mocked: argument preflight, missing/malformed unrelated queues, source selection, correct success timestamps, persisted failures, lock contention, failed atomic replacement and preserved Steam/all queue behavior. No mock falls through to a real network request. All **293 tests**, the build and diff checks passed. The whole-catalogue index still prevents collisions, while selected checks make no unrelated source or review requests.

**Actual recovery:** Ran the real CLI with `--store gog` at **2026-12-03 22:16:16.243 UTC**, capturing its actual responses. Exactly **three GOG requests** returned HTTP 200: homepage configuration at **22:16:17.431**, giveaway section at **22:16:17.748**, and [Overclocked product metadata](https://api.gog.com/products/1438770870?locale=en-US&expand=description) at **22:16:18.674**. GOG returned to healthy and its existing offer/facts observation advanced. Its product, first observation, deadline, claim destination and descriptive values stayed the same. Steam/Epic remain checked at **22:03:02.836**; the last complete successful catalogue check remains **21:00:58.323**. The other ten campaign records, announcements, player reviews and candidate-file bytes/modification time were unchanged. All **11 game URLs** remained stable. No fabricated or replayed response was used for this write.

**Preview and coverage:** After rebuilding/restarting the preview, Chrome checked the homepage, GOG page and Overclocked detail. The GOG source warning was gone; claim counts remained **2 / 1 / 1** with no trial actions. The actual public API exposed the independent store timestamps, RSS contained **two items**, and the sitemap still contained **17 URLs**. No page errors occurred. A separate read-only audit of the saved GamerPower Steam response found just Dwarven Realms, explicitly an Alienware-account/points/Steam-key offer; its exclusion from direct-store giveaways is correct. No additional source calls or catalogue additions were justified by that lead.

**Scope:** Local source-selection/recovery, regression coverage, the real GOG update, maintenance notes and this log. Page design, automatic full-check schedule and remote state are unchanged. No push or deployment occurred.

**Commit message:** `Add targeted local store refresh and recover GOG`

## 2026-12-04 · 55 · Match historical links and GOG guidance to the visitor's intent

**Historical navigation:** Recently ended and archive rows labelled their destination as offer history, but linked to the top of the game page. Independent Chrome checks with two campaigns for the same GOG game reproduced the consequence: choosing the old offer opened the newer current-claim hero, with no active-state shortcut to the history below. Change only these historical row destinations to the existing `#offer-history` heading. Keep current cards, current/upcoming status links and canonical URLs unchanged. The heading was already keyboard-focusable; native navigation now puts the visitor in the intended section without new script or styling.

**GOG price explanation:** A visitor arriving directly on Overclocked's detail can follow an official-source link to the ordinary product page and encounter a price, even while the separate giveaway is valid. The saved [official giveaway-section response](https://sections.gog.com/v1/pages/2f/sections/5fc1d634-cb15-4288-a390-3d4da7d981b6?countryCode=US&locale=en-US&currencyCode=USD) at **2026-12-03 22:16:17.748 UTC** contains the current giveaway and both regular base/final prices of **USD 14.99**. The store-page FAQ already explains this distinction; the game detail did not. Replace the vague follow-a-link clause in the existing GOG claim step with an explicit explanation that the regular game page may still show a price and the visitor should use the giveaway banner. Preserve the current official CTA, sign-in/button instructions, email-consent qualification and library confirmation. This text only appears in active keep claim guides; it does not claim that any priced GOG product can be obtained free.

**Automated validation:** A new historical-destination regression failed against the original links, while its current-card/canonical/focus-target control passed. Both pass after the change. Two older assertions were updated to expect the history fragment only for ended rows; live/upcoming archive links still open the game page normally. All **295 tests**, the build and diff checks passed. No persistent test was added merely to mirror the new explanatory sentence.

**Browser validation:** Chrome completed **12 keyboard history journeys** through homepage recently-ended rows and a filtered GOG archive, with desktop/tablet/mobile widths **1440px, 768px, 390px and 320px** and additional JavaScript-disabled checks at 1440px/390px. Every destination had the correct hash, visible and focused history heading, both historical/current entries, and its independent current claim action intact. No page errors or horizontal overflow occurred. The two-campaign catalogue existed only in intercepted browser responses.

The actual GOG detail also passed **four visits and eight normal/200% text layouts** for the three claim steps. The price explanation, retained consent instruction and library link were verified, and desktop/mobile guide screenshots were inspected. The saved catalogue remained byte-for-byte unchanged; no source observation was renewed for this content/navigation work.

**Scope:** Historical link fragments, one GOG explanatory clause, regression expectations, maintenance notes and this log. Page design, routes, game identities, source collection and database remain unchanged. No push or deployment occurred.

**Commit message:** `Improve history destinations and GOG claim guidance`

## 2026-12-04 · 56 · Explain uncertainty using the offer's actual evidence source

**Problem and change:** An independently reviewed publisher trial becomes unconfirmed after its manual evidence expires, even while automatic Steam checks remain healthy. Its detail, search description and pending archive row incorrectly described that condition as awaiting a store check. Use publisher-specific wording in those three unconfirmed branches. The detail now says that access cannot currently be confirmed from the publisher's announcement and instructions; the archive identifies it as a publisher offer. Ordinary store offers retain their existing wording. The wording also covers a freshly reviewed publisher announcement that specifies an end date but no hour: it does not promise that another check alone resolves the missing deadline. Do not change evidence lifetimes, status calculation or access authorization.

**Coverage research:** A real read-only Epic coverage audit at **2026-12-03 22:28:48.311 UTC** found two GamerPower leads and one eligible featured Epic offer. [Strange Antiquities](https://store.epicgames.com/en-US/p/strange-antiquities-e37660) was already covered by both the live feed and saved catalogue. [MAFIA HOTEL](https://www.gamerpower.com/mafia-hotel-epic-games-giveaway) still required official US-market verification. Its third-party reported December 7 end time had no verified time zone. Search-indexed Epic results included an older November campaign; those snippets do not establish the current price, license and deadline. A possible game site returned a coming-soon statement, but its connection to the Epic listing/publisher was not independently established. Neither it nor player reports justified importing the offer. Challenged Epic product/GraphQL routes were not retried. This audit added no games and renewed no catalogue observations.

**Independent checks:** Read-only review confirmed the new wording for both exact 24-hour publisher-evidence expiry and fresh evidence on an end-date-only deadline. A separate seven-case coverage audit checked current, upcoming, expired evidence, withdrawn, ended, unverified-start and mismatched product-link scenarios. Known upcoming coverage does not imply an active claim; the other ineligible scenarios remained excluded. No coverage implementation change was warranted.

**Validation:** One existing HTTP assertion was updated to reflect the new publisher-specific text while retaining the assertion that expired evidence cannot expose a play action. All **295 tests**, the build and diff checks passed. Fixed-time before/after comparisons kept all **11 actual game pages, the homepage and archive byte-for-byte identical**. Six in-memory cases confirmed that only the three unconfirmed publisher details changed; pending trial archive rows changed correspondingly, while ordinary store, active publisher and ended publisher controls remained identical. The unconfirmed publisher-keep case remained absent from the trial archive.

Chrome checked both expired-evidence and date-only publisher fixtures at **1440px, 768px, 390px and 320px**: **eight detail visits, eight archive visits and sixteen normal/200% text layouts**. Pending pages showed the new description, no claim/play actions or claim guides, and a keyboard-focusable original publisher source. Desktop/mobile hero screenshots were inspected. No page errors or horizontal overflow occurred. Fixtures existed only in memory/intercepted browser responses; the saved catalogue stayed unchanged.

**Scope:** Conditional status copy, one existing assertion and this log. No source acquisition, catalogue, database, page design, push or deployment changes.

**Commit message:** `Clarify unconfirmed publisher offer status`

## 2026-12-04 · 57 · Keep sitemap entries consistent with routable game details

**Audit and defect:** The actual catalogue's **11 games and 17 sitemap URLs** all remained reachable from the homepage through server-rendered links, including archive filters. Independent traversal visited **28 page/filter URLs**. The 17 canonical pages returned 200, had distinct titles and correct self-canonicals, and were not marked noindex. A compatibility fixture nevertheless exposed a mismatch: the sitemap accepted any known store, while game details also require a `keep` or `trial` category. A saved non-offer record therefore generated a sitemap URL whose detail immediately returned 404/noindex. The current real catalogue contains no such record; this was reproduced with an in-memory saved catalogue through the actual Worker.

**Change:** Apply the detail renderer's supported-category condition when adding game URLs to the sitemap. Retain current, pending and ended keep/trial pages, and deduplicate shared game identities as before. Do not alter game routing or delete source records.

**Validation:** A new HTTP regression first failed with exactly one unexpected `/game/nonoffer/` sitemap URL. Its six supported current/pending/ended page controls already returned 200; unsupported category/store pages returned 404. After the fix, the exact sitemap comparison passes, including a valid game sharing its slug with an unsupported record and appearing only once. All **296 tests**, the build and diff checks passed. A second check used the newly built Worker with the existing local database opened read-only: all **17 real sitemap URLs** still returned 200, self-canonicals and distinct titles, with no noindex page. No visual layout changed, so another screenshot suite was unnecessary.

**Update signals:** A separate read-only Worker audit passed four cases: independent store freshness after a targeted recovery; a publisher trial's exact manual-evidence expiry; a date-only deadline entering its uncertain end day; and an ended detail remaining without a claim action. Dynamic responses are `no-store`; page refresh boundaries do not renew source evidence. No cache change was justified. The sitemap still omits `lastmod`: the last store poll is not necessarily a significant page change. This is consistent with Google's [sitemap guidance](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap). Google's [crawlable-link guidance](https://developers.google.com/search/docs/crawling-indexing/links-crawlable) also informed the internal-link traversal; passing these checks does not establish production indexing or rankings.

**Follow-up found:** A separate multi-store fixture showed a pending/upcoming Epic row opening a shared detail whose first screen represented an active Steam trial. Its Epic history entry remained available farther down the page. This is a navigation-context issue, not incorrect claim authorization; prepare a targeted history destination in the next iteration. The real catalogue does not currently have this overlap.

**Scope:** One sitemap eligibility condition, one HTTP regression, maintenance notes and this log. Catalogue observations, database contents and page design remain unchanged. No push or deployment occurred.

**Commit message:** `Exclude unsupported offers from the game sitemap`

## 2026-12-04 · 58 · Preserve the selected campaign when a game has several store offers

**Reproduced problem:** A valid multi-store fixture combined an Epic keep offer awaiting confirmation with a current Steam trial for the same game. The Epic board's status row correctly described the Epic offer, but its plain detail link opened the Steam trial hero. The Epic status was only available farther down the shared history. The same mismatch occurred for a second upcoming campaign when an earlier announcement occupied the hero. This was a fixture-based navigation defect; the current real catalogue does not yet contain these overlaps.

**Change:** Extract the existing detail selection logic into one internal helper and share it with status-list destinations. If the clicked campaign is already represented in the hero, retain its normal game URL. Otherwise, append the fragment of that campaign's history entry. History items now have stable `history-*` IDs and `tabindex="-1"`; encoded fragments navigate and focus natively without JavaScript. Distinguish them from existing `offer-*` active-action IDs. The hero can show several live offers, so every displayed live campaign keeps its direct link. Preserve the existing recently-ended/archive `#offer-history` destination, canonical URLs, metadata selection and claim eligibility.

**Regression validation:** Four new tests initially produced **two failures and two passing controls**. They cover pending/upcoming Epic offers alongside a Steam trial, a single pending/upcoming hero with older history, two upcoming editions, and two independent live trial entrances. Assertions check the exact selected destination, encoded campaign IDs, a unique focusable history target, campaign status, unchanged canonical and claim counts, and input immutability. Two existing history-count assertions now accept attributes on list items while retaining their two-entry requirement. All **300 tests**, the build and diff checks passed.

**Browser and content validation:** Chrome completed **12 keyboard journeys** at **1440px, 768px, 390px and 320px**, including JavaScript-disabled desktop/mobile cases, and **24 normal/200% text layouts**. Pending/upcoming Epic links reached and focused the exact Epic history item; the next Tab reached its official source. The Steam trial remained independently available and no Epic claim action appeared. No page errors or horizontal overflow occurred; desktop/mobile history screenshots were inspected. Synthetic cross-store records existed only in intercepted responses.

Fixed-time comparisons of **27 actual detail, store, home and archive/filter renders** were identical after removing only the newly added history-item attributes. No visible content or current navigation changed, and the catalogue remained byte-for-byte unchanged. No source observation or database state was renewed for this work.

**Scope:** Shared selection logic, contextual status links, native history targets, regression coverage, maintenance notes and this log. No CSS, client script, source acquisition, push or deployment changes.

**Commit message:** `Link cross-store statuses to their matching campaign history`

## 2026-12-04 · 59 · Describe linked artwork and recheck the current giveaway catalogue

**Competitor/content audit:** Read [FreeToKeep's homepage](https://freetokeep.gg/), its [Strange Antiquities](https://freetokeep.gg/game/strange-antiquities) and [Overclocked](https://freetokeep.gg/game/overclocked-a-history-of-violence) pages, and the [IndieGameBundles limited-time list](https://www.indiegamebundles.com/category/free/temporarily-free/) at **2026-12-03 22:55:08–09 UTC**, followed by its [Strange Antiquities article](https://www.indiegamebundles.com/strange-antiquities-is-free-on-epic-games-store/) and [Overclocked article](https://www.indiegamebundles.com/overclocked-a-history-of-violence-is-free-on-gog/) at **22:55:28**. All six returned HTTP 200. No new eligible direct-store PC giveaway was found. Existing gameplay, sequel-independence, version, trailer and claim guidance already covers the useful facts in these pages. Additional competitor company/social links or scores did not establish a current player-information gap. A separate review of saved official fields likewise found no justified language/input-device expansion: Epic's feed lacked explicit language/controller facts, while GOG's extra language detail only established English text/audio, not the roles of every listed language. No speculative fields were added.

**On-page improvement:** Independently clickable game-card images had a valid `aria-label` on the link but an empty image alternative. Add `Details for [game title]` to the image itself, matching the existing accessible link name and safely escaping the title. This applies to current cards and the same cards used for related current giveaways. Detail heroes remain decorative; archive thumbnails still accompany visible linked game titles and retain empty alternatives. [Google's image-link guidance](https://developers.google.com/search/docs/crawling-indexing/links-crawlable) identifies image alternatives as link anchor text; [W3C's functional-image guidance](https://www.w3.org/WAI/tutorials/images/functional/) recommends describing the action/destination. The previous links were already named for assistive technology, and this change does not establish an indexing or ranking gain.

**Observed fallback correction:** Chrome's blocked-image check revealed that the inherited zero line height clipped the top half of native alternative text. Set a normal line height on linked game images only. After the change, mobile/desktop blocked-image screenshots showed the complete text vertically. Normal card dimensions remained identical when toggling the old/new line height. Increment the stylesheet URL version; leave the client script unchanged.

**Official source update:** The next real full check began at **2026-12-03 23:03:37.252 UTC**. All **ten requests returned HTTP 200**: Steam discovery/featured promotions, Fallout and Starship store pages/metadata, Epic's featured free-games feed, and GOG's configuration/giveaway section/product response. All three source records and the full-success timestamp advanced. No candidates or new campaigns appeared. The **11 campaign records**, game URLs, claim destinations, deadlines, descriptive/requirement values and reveal schedule stayed the same. Only successful observations advanced; Arkheron's independent publisher evidence and the saved player-review aggregates remained unchanged. The current keeps are still Strange Antiquities on Epic and Overclocked on GOG.

**Validation:** Existing artwork assertions now distinguish linked-image alternatives from decorative images while retaining source/size/priority checks. All **300 tests**, the build and diff checks passed. Fixed-time comparisons of **16 rendered pages** changed only linked-image alternatives and the stylesheet version; nine non-current-keep details received alternatives through their related current cards. Chrome completed **12 homepage/store journeys across 1440px, 768px, 390px and 320px**, checking unchanged link names, keyboard focus, destinations, normal card geometry and no horizontal overflow. Two blocked-image layouts were inspected, and a temporary screenshot-based card with quotes, an ampersand and angle brackets verified correct escaping through the `picture` path. No page errors occurred. No persistent test was added simply to mirror the wording.

After rebuilding/restarting, the actual preview returned 200 for the homepage, all three store pages and both current keep details, with claim counts **2 / 0 / 1 / 1 / 1 / 1**, no trial actions and no source warnings. The API reported all three new successful checks; RSS contained **two items**, and the sitemap retained **17 URLs**. Fixtures and browser experiments did not change the catalogue; the only data write used the captured real official responses.

**Scope:** Linked-image alternatives and fallback line height, existing assertion updates, one due official-source refresh, maintenance notes and this log. Page structure and giveaway eligibility remain unchanged. No database writes, push or deployment occurred.

**Commit message:** `Describe linked artwork and refresh current giveaways`

## 2026-12-04 · 60 · Retain official Steam extensions discovered after a recorded deadline

**Reproduced defect:** A saved Steam trial ended at noon. An independent lead caused a real-format official inspection at exactly that old deadline (or afterward), returning the same start and a new future end for a paid base game. Both official requests succeeded, but the old record was outside the scheduled `tracked` set. The matching proposal was then excluded from new candidates, so the refresh reported success, discarded the candidate and left the page ended with no Play action. The same inspection one millisecond before the old deadline worked; explicit approval also worked. This was reproduced with in-memory responses, not an assertion that a currently tracked live game actually received an extension.

**Change:** For an app that is actually inspected, save a positive official proposal matching an existing campaign even when that record was not originally due for polling. Continue applying negative/unconfirmed results only to the original tracked set. Unmatched historical records and publisher-specific access stay untouched. No additional historical apps are scheduled for requests. A closed trial requires an explicit, time-zoned start matching the same instant before it can be extended; a different start on the same calendar day creates its own campaign and preserves the old history. Equivalent timezone representations match, but a date-only start does not invent a midnight start time.

**Compatibility review:** Independent review caught an over-restriction in the first patch: checking only `end > now` treated unknown-end or still-uncertain date-only legacy windows as closed. Use the existing `statusOf` classification so their original same-day correction behavior remains, including Pacific end-day boundaries. Once a date-only window is actually ended, a different precise start creates a new record. This shares the site's date interpretation instead of introducing another UTC-only cutoff.

**Regression validation:** Seven initial tests produced **four failures and three passing controls** against the original code. Two additional parameterized tests reproduced the intermediate legacy-window regression and check timezone/date-only start distinctions. All **nine focused tests** now pass, covering exact deadline boundaries through explicit discovery and saved queues, no extra polling without a lead, negative official responses, same-day new campaigns, publisher isolation in both record orders, independent success during a discovery-source failure, current-window corrections and five legacy/date cases. All **309 tests**, the build and diff checks passed. Successful updates keep the campaign's ID/recommendation and game URL; rendered trials have one Play action and no Claim action.

**Saved-source replay:** Replayed all **ten actual HTTP 200 responses** captured at **2026-12-03 23:03:37.252 UTC** through the full three-store refresher without network or file-catalogue writes. The unmodified before-state reproduced the current saved catalogue exactly. A second in-memory variant changed only Fallout's earlier stored deadline to the check instant; the same official response then correctly restored its verified window, again producing the exact current catalogue. Both passes retained two homepage/RSS keeps and one Fallout trial action. These are offline checks, not renewed observations or a report of an actual Fallout extension.

**Other audit results:** Eight separate offline Epic/GOG checks covered saved-response replays, the earlier real GOG failure/recovery, valid product/title changes, withdrawal/restoration and adjacent Epic windows. Existing identity/history behavior held; no change to those adapters was warranted. The latest actual official observations remain **23:03:37.252 UTC**.

**Scope:** Steam matching/update logic, nine regression tests, maintenance notes and this log. Current catalogue, candidate queue, source observations, page templates and database remain unchanged. No push or deployment occurred.

**Commit message:** `Preserve Steam trial extensions discovered after expiry`

## 2026-12-04 · 61 · Reject ambiguous local maintenance commands before they act

**Reproduced problems:** Real CLI runs in isolated directories showed that invalid discovery IDs could be ignored while an otherwise ordinary refresh still read/wrote its catalogue and queue. Hexadecimal, exponential and padded numeric approval strings were accepted through numeric coercion. An empty approval with no category could fall through to a general refresh; missing/invalid approval categories were rejected only after taking the data lock and reading files. Combining discovery with approval silently ignored the discovery request. A separate argument/path check also established that `--data-dir ""` fell back to the real project data directory, undermining an intended isolated operation.

**Change:** Validate the presence and syntax of explicit app-ID options, approval category and incompatible operation combinations before the lock or data reads. Accept canonical decimal Steam IDs **1 through 4294967295**, with no whitespace or leading zeros. Validate every repeated discovery value before proceeding. Approval requires `keep` or `trial`; any category supplied without approval is an error, including an empty value. Reject empty/whitespace-only explicit data directories and use the default directory only when the option is omitted. Preserve valid paths containing spaces, normal default/scoped refreshes, repeated discovery and the core/Worker interfaces. Update CLI help and maintenance notes with these concrete rules; ordinary repeated single-value parser behavior is outside this change.

**Test isolation:** Extend the existing real-child-process harness with positive official keep/trial fixtures and metadata; every HTTP request remains mocked, with no fallback to the network. Before exercising empty-directory arguments against the old script, add a guard that records and rejects every filesystem operation outside the temporary data directory before calling the real filesystem function. The baseline then recorded an attempted write of the project's `.refresh.lock` without performing it. No production catalogue or lock was touched to reproduce the bug.

**Validation:** The isolated CLI suite covers **37 invalid invocations**, including mixed valid/invalid discoveries and both empty-directory forms. Every final invalid case exits unsuccessfully with a clear relevant message and an empty data/lock/network trace. Positive controls check distinct repeated IDs at both numeric bounds, successful keep/trial approval with official revalidation, preservation of unrelated candidates/source checks, and paths containing spaces. The focused suite passed **49 tests including parameterized subtests**; the full suite passed **351 tests**, the build and diff checks passed, and the actual help output was reviewed. Repository catalogue and candidate files retained identical bytes and modification times across validation.

**Scope:** Local CLI preflight/help, isolated regressions, maintenance notes and this log. No source refresh, current catalogue changes, Worker behavior, page changes or database writes. No push or deployment occurred.

**Commit message:** `Validate local refresh intent before catalogue access`

## 2026-12-04 · 62 · Match player-review link wording to its verified destination

**Source audit:** Re-read Steam's current [IUserReviewsService documentation](https://partner.steamgames.com/doc/webapi/IUserReviewsService?l=english) at **2026-12-03 23:31:51 UTC**. Its enums confirm `purchase_type: 0` means Steam purchases, `review_type: 0` includes both positive and negative reviews, `languages: ['all']` includes every language, and `filter_offtopic_activity: true` excludes activity under Steam's off-topic filtering. The existing request and visible statistical scope agree. `num_per_page: 1` limits returned review entries, not the query-summary totals. These are Steam-purchase reviews, including when displayed beside a separately verified Epic/GOG offer. No score API request or observation renewal was needed for this audit.

**Observed improvement:** The Overclocked review section said “Read player reviews on Steam” while its independently verified destination was the Steam product page, without a confirmed review fragment. Use “View Steam store page” for that destination; keep the existing review wording for sources whose returned URL includes the verified review fragment. Retain all exact source URLs, aggregate values, attribution and freshness behavior. No guessed anchor was added.

**Validation:** All **351 tests**, the build and diff checks passed. Actual Chrome checks covered both current keep details at **1440px, 768px, 390px and 320px**, with normal and doubled text sizes: **16 layouts**, accurate accessible link names/destinations, visible focus, unchanged scoped scores and one independent claim action per page, no horizontal overflow or page errors, and no browser review-API calls. Mobile/desktop screenshots were inspected. No persistent test was added solely to mirror this wording.

**Scope:** One conditional link label, maintenance documentation and this log. The catalogue, source timestamps, review snapshots, candidate queue, page structure and database are unchanged. No push or deployment occurred.

**Commit message:** `Match Steam review link labels to verified destinations`

## 2026-12-04 · 63 · Recheck giveaway availability when a claim link is activated

**Reproduced defect:** The visible-page timer runs every 15 seconds. Using the two real current keep records in memory, Chrome loaded each detail five seconds before its deadline (or the 24-hour verification limit), then advanced to one millisecond after that boundary without an interval tick. The old Claim and guide were still present. Mouse and Enter activation navigated toward the official destination and recorded a claim click, while the server's render at the same instant correctly had no claim action. All external navigation was intercepted before reaching a store; no real campaign dates or verification records were changed for this experiment.

**Change:** Run the existing server-aligned status check synchronously when an offer link receives `click` or `auxclick`. If the page is refreshing or the check detached that action, cancel the browser's default navigation and return before analytics. Valid primary/keyboard clicks retain their existing behavior and DNT/GPC rules; valid middle clicks remain unblocked and retain the previous absence of click telemetry. The same selector covers current Claim, Play and publisher instruction links. Ordinary links do not invoke this check. Increment the script URL version to `claim-check`; keep the markup, style and periodic/background recovery behavior unchanged.

**Regression validation:** Six added tests produced **four failures and two passing controls** against the old script. They cover exact and post-deadline activation between ticks on home/detail pages, verification expiry before the game deadline, initial clock skew, sleep-related timing gaps, a missing global boundary, valid clicks, privacy and ordinary navigation. Existing analytics stubs now supply the real DOM's connection status and click-event type, retaining their original signal assertions. All **357 tests**, the build and diff checks passed. Repeated activation during a pending refresh does not start another reload.

**Actual Chrome validation:** The independent browser harness ran **18 cases per version**: both current games × deadline/verification/still-valid boundaries × mouse/Enter/middle activation. All **12 expired cases** in the new version cancelled the event, produced no external navigation or claim signal, and performed exactly one reload. The **four valid mouse/Enter cases** retained their official destinations and one claim signal each; both valid middle events remained unblocked. This headless Chrome did not expose a popup/navigation for either old or new valid middle clicks, so that result establishes cancellation behavior only, not a verified middle-click destination. An already-open browser-native context menu remains outside page event handling.

After rebuilding/restarting, the actual preview returned 200 for the homepage, three store pages and both current keep details, with claim counts **2 / 0 / 1 / 1 / 1 / 1**, no trial actions and the new script. The catalogue and candidate queue are unchanged; the latest real official observations remain **2026-12-03 23:03:37.252 UTC**. Browser fixtures and intercepted signals did not write to them or to operational storage.

**Scope:** Client activation checks, script version, regression coverage, maintenance notes and this log. No source polling, design changes, push or deployment occurred.

**Commit message:** `Recheck giveaway validity when claim links are activated`

## 2026-12-04 · 64 · Make unsaved scheduled refreshes observable

**Competitor/content review:** Read GamerPower's [Overclocked](https://www.gamerpower.com/overclocked-a-history-of-violence-gog-giveaway) at **2026-12-03 23:41:52 UTC**, [Strange Antiquities](https://www.gamerpower.com/strange-antiquities-epic-games-giveaway) at **23:42:29**, and IsThereAnyDeal's corresponding [Strange Antiquities](https://isthereanydeal.com/giveaways/16853/) and [Overclocked](https://isthereanydeal.com/giveaways/16850/) details at **23:42:49**; all returned HTTP 200. Their store-entry, login and library instructions revealed no missing prerequisite in the existing three-step guides. The site already explains confirming ownership, claiming before the cutoff and installing later. In particular, its GOG guide already explains the giveaway banner when the regular product page still shows a price. Additional counters, tags or reminder controls did not justify a new content block. ITAD's “Free until 1.0” listing for [Ruins To Fortress](https://isthereanydeal.com/giveaways/16846/) did not establish a normally paid base-game giveaway within the current scope.

**Independent Steam discovery:** Read [SteamDB's public free-promotions page](https://steamdb.info/upcoming/free/) successfully at **23:43:31 UTC**, without a challenge. Its Free to Keep entries supplied no new qualifying game: the official [Edge of Memories costume pack](https://store.steampowered.com/app/3896600/) explicitly requires the base game and is DLC; [Counter-Strike 2](https://store.steampowered.com/app/730/) is free-to-play; the [World of Warships starter pack](https://store.steampowered.com/app/844890/) returned regional unavailability and could not establish an eligible US base-game license/window. No region change or alternate route was attempted. Third-party future predictions remained unverified, and Play For Free entries remained trials. Two exact-date Reddit searches returned no results, which does not establish that no community posts exist. No new offer or verification date was added.

**Reproduced update defect:** The Worker correctly uses a revision check to protect concurrent approvals and newer refreshes. However, a scheduled refresh whose save lost that race simply returned, with no result log or rejected invocation. An offline replay of all ten saved official responses from round 59 paused the Epic response while a real HTTP approval in an in-memory database wrote revision 8. The later cron write from revision 7 changed zero rows, but reported normal completion. Its new observations for both current keep games were discarded silently. The winning approval itself was preserved correctly.

**Change:** Preserve the revision guard and report the unsaved invocation with one compact `catalog_refresh` warning containing `saved: false`, `ok: false`, `reason: "revision_conflict"`, its original revision and attempt time. Reject the scheduled handler with a clear unsaved-result error. Successful saves now explicitly log `saved: true`. The conflict is a persistence result, not a claim that a store failed: do not overwrite the winner, change stored source health or merge the older snapshot. There is no new automatic retry or network loop. Maintenance guidance explains reading the latest status before a deliberate retry; the next scheduled run also starts from that state. This uses Cloudflare's documented [scheduled handler lifecycle](https://developers.cloudflare.com/workers/runtime-apis/handlers/scheduled/) and [custom/error logging](https://developers.cloudflare.com/workers/observability/logs/workers-logs/), without configuring an external alert or claiming production verification.

**Validation:** Two permanent concurrent-approval cases, covering a successful source result and a partially failed result, failed against the old handler and now pass. They verify rejection, one bounded conflict record, no saved-result log, byte-equivalent winning database rows, preservation of the editorial recommendation, a successful explicit retry from revision 8 and subsequent duplicate-cron suppression. Existing initialization, partial-success, failure and recovery checks also pass. All **360 tests**, the build and diff checks passed.

The independent saved-response replay confirms the normal ten-request refresh still saves both keep observations. With concurrent approval, the new handler rejects with exactly one conflict record, leaves the winning row/source health/approval intact, and adds no requests or retries: twelve requests total, including the approval's two official checks. This is an offline replay, not renewed source evidence. The rebuilt preview remains 200 with two current keep claim actions and no trial actions.

**Scope:** Scheduled conflict reporting, regression coverage, maintenance guidance and this research log. Actual catalogue/candidate files, evidence timestamps, database contents, page content and design remain unchanged. No push or deployment occurred.

**Commit message:** `Report unsaved scheduled refreshes on revision conflicts`

## 2026-12-04 · 65 · Right-size a measured oversized history thumbnail

**Measured problem:** Cold Chrome homepage visits at desktop and phone widths fetched Bread & Fred's historical artwork before scrolling. Its 960 × 540 source transferred **118,534 bytes** despite a visible history frame of about **61 × 45 CSS pixels** on mobile or **96 × 48** on desktop. Current keep details each loaded one cover and showed only small measured layout shifts (0–0.0014); they did not justify another image-loading change.

**Source evidence:** Decoded the original [official Epic artwork](https://cdn1.epicgames.com/spt-assets/545b4dd8bb364c12b719268198a93ef3/bread-and-fred-3jnwn.jpg?resize=1&w=960) and its actual 192/288 width responses at **2026-12-03 23:53:44.574–.793 UTC**. All returned 200 and measured **960 × 540**, **192 × 108** and **288 × 162**. That pass received a 118,534-byte AVIF original and 12,332/25,230-byte JPEG thumbnails. Later actual page visits received 7,160-byte WebP and 15,776-byte AVIF thumbnails at the same URLs. Record the response format and time with byte measurements; the CDN does not guarantee one encoded size for a given width.

**Change:** Add an exact-source profile for those three inspected URLs, applied only to history rows. Keep the original as `src` and high-resolution candidate. Use native lazy `sizes="auto, 960px"`, explicit verified dimensions and a centered image that covers the existing cropped frame. This lets the browser use the actual rendered image width, including the pixels needed to cover the frame's height, while preserving its visible crop. Browsers unable to use auto-sizing fall back to the original width. Current cards, detail heroes, sharing images and unknown/changed source URLs keep their previous behavior. Update the stylesheet URL version; no client script is added.

**Sizing experiment:** Initial fixed/`rem` size hints selected a smaller image after author root text was enlarged to 200%, because that source-size evaluation did not track the resulting container layout. A bare `auto` hint accounted for the element's width but not the extra image area needed by the mobile crop. The final narrow CSS rule makes that actual coverage width explicit without changing the outer frame. Eight isolated before/after cases had identical frame position and dimensions; the largest measured crop discrepancy was about **0.008 CSS pixels**, from subpixel rounding. [MDN's image sizing documentation](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/img#sizes) explains lazy auto-sizing, intrinsic dimensions and fallback source sizes.

**Validation:** All **360 tests**, the build and diff checks passed. Fixed-time comparisons of **28 rendered pages** changed only the stylesheet version and the intended image attributes on six home/store/archive variants; all other markup, game details and structured data matched. Actual rebuilt Chrome checks covered **12 cases** across **320px, 390px, 768px and 1440px**, DPR 1–4, doubled root text, home and archive. The **11 JavaScript-enabled cases** made one thumbnail request each. At 390px/DPR 2 the measured thumbnail body fell from **118,534 to 7,160 bytes** (about **94%**); normal DPR 3 selected 288px, while high-density/enlarged cases used the original where needed. Screenshots at mobile, desktop and 200% text were inspected; no horizontal overflow or material crop change appeared. This is an asset-byte improvement, not a measured production LCP claim. No persistent test was added merely to mirror the reviewed profile.

**No-JavaScript observation:** The archive still rendered correctly. Chrome initially requested 960px and then selected 192px. Three native CDP repetitions without image interception showed the original request cancelled before any recorded response headers/body and only the 7,160-byte thumbnail completing. Do not describe that case as a single request or promise the same cancellation timing in every browser; no JavaScript workaround was added.

**Separate cache audit:** All 16 bundled assets matched their source bytes and expected GET/HEAD behavior without a database read. In an isolated actual Chrome run, the first static-page visit transferred 91,897 bytes of local assets; ordinary navigation and normal reload then reused them with zero resource-body transfer. No present caching defect was established, so no validator/preload/cache-policy change was made. One-hour-expired-cache behavior was not measured in that check.

**Scope:** One verified history-art profile, native responsive markup, one narrowly applied CSS rule, maintenance notes and this log. Catalogue/candidate files, offer evidence and database contents remain unchanged; image inspections did not renew giveaway verification. No push or deployment occurred.

**Commit message:** `Serve verified small artwork for history thumbnails`

## 2026-12-04 · 66 · Reverify the hourly catalogue and keep every public view consistent

**Due source check:** The next actual full check began at **2026-12-04 00:04:27.892 UTC**, just over an hour after the previous complete observation. All **ten requests returned HTTP 200** between **00:04:29.483 and 00:04:31.512**: nine official store requests covering Steam featured promotions, two tracked Steam store pages/metadata, Epic's featured feed and GOG's configuration/giveaway/product, plus GamerPower's Steam discovery feed. The local catalogue lock and atomic writes were used. No new candidate or campaign appeared.

**Current offers:** The two verified keeps remain **Strange Antiquities** on Epic, ending **2026-12-10 16:00:00 UTC**, and **Overclocked: A History of Violence** on GOG, ending **2026-12-05 14:00:59 UTC**. Their product/campaign identities, start/end times, permanent game URLs and official claim destinations are unchanged. Steam has no confirmed current keep offer in this catalogue. The two automatically checked Steam trials remain outside the homepage and RSS.

**Data integrity:** Exactly **17 leaf values** changed, all actual observation times: the complete-success timestamp, successful store-check/attempt timestamps, four automatically verified records, their independently fetched facts/requirements where applicable, and the Epic reveal's verification time. Restoring only those observed dates produces an object deeply identical to the previous catalogue. All **11 campaign records** and paths remain; candidate-file bytes, Arkheron's separate publisher evidence and every player-review snapshot are unchanged. Review metadata had not reached its independent retry/refresh interval, so no review API request was made.

**Independent replay:** A second reviewer replayed the ten captured responses at their original observation time with all network calls replaced locally. It produced the exact saved catalogue and the same request URL multiset, with no additional or uncaptured request. This validates the recorded update without generating another source observation or writing a fixture to real data.

**Validation:** All **360 tests**, the build and diff checks passed. The rebuilt preview returned 200 for the homepage, all three store pages and both current keep details, with claim counts **2 / 0 / 1 / 1 / 1 / 1**, no trial actions and no source/fallback warnings. The API reports all three new successful checks. All four RSS feeds are byte-identical to their prior-catalogue output at the same time, retaining item counts **2 / 0 / 1 / 1** and stable item identities. All **17 sitemap URLs** returned 200 with one H1. The approved shared heading remains intact.

**Scope:** One due real catalogue refresh and this log. No page/code changes or operational database writes were needed; captured/replayed observations were kept distinct. No push or deployment occurred.

**Commit message:** `Refresh verified store observations and confirm feed consistency`

## 2026-12-04 · 67 · Describe unconfirmed offers without implying a check never ran

**Reproduced mismatch:** A successful Epic featured-feed check or GOG homepage check can stop confirming a previously tracked offer. The real refresh logic then retains its record with `unconfirmedAt` while the store check itself is healthy. In isolated copies of the current two keep records, valid empty promotion inputs reproduced that state. Detail text and search descriptions still said the offer needed or awaited a fresh check, and an otherwise empty store page said the same thing. This could describe a just-completed check as pending. Steam's successful non-free observation and independently withdrawn Epic evidence can also lead to this state, so neither “ended” nor a newly invented check time is a safe replacement. These were fixtures, not a report that either current live giveaway was withdrawn.

**Change:** Ordinary unconfirmed details and metadata now say the offer's availability cannot currently be confirmed. Retain the existing state heading, recorded dates, official history source and current-giveaway navigation. On empty boards, use the fresh-check heading only when their displayed store observations are actually missing, stale or unsuccessful; otherwise use the existing “No verified … giveaways to claim right now” heading and keep pending offers listed below. Publisher-specific explanations stay intact. No eligibility, deadline, freshness or source-acquisition rule changed.

**Validation:** Expanded the existing GOG withdrawal/recovery integration test to check the healthy-source empty board, pending detail metadata, preserved official source and absence of claim actions/guides. It failed against the earlier heading and now passes. Existing state/identity assertions were updated for the revised wording. All **360 tests**, the build and diff checks passed. Fixed-time renders of **28 actual pages** remained byte-identical because none of the real catalogue's current entries needs this revised unconfirmed branch.

Chrome checked both real-game fixture identities across active, freshly unconfirmed and 25-hour-stale states, on store/detail pages at **320px, 390px, 768px and 1440px**: **48 page visits and 96 normal/200% text layouts**. Active details kept their claim action and guide. Both unconfirmed states had neither, retained focusable official sources and accurate metadata/Open Graph descriptions, and offered navigation to current giveaways. Only stale store pages displayed a source-check warning. No page errors or horizontal overflow occurred; mobile/desktop and enlarged-text screenshots were inspected. All upstream inputs stayed in memory and external browser requests were blocked.

**Separate navigation audit:** Twelve Chrome journeys from six real ended details through their current recommendations, game details and store pages retained the correct campaign and claim destinations. A multi-store fixture also confirmed that an earlier-ending Epic offer does not erase a still-active Steam entrance or change the whole page's metadata to ended. The existing same-store recommendation preference and contextual history links therefore needed no change.

**Scope:** Unconfirmed-state wording and empty-board condition, existing regression assertions, maintenance notes and this log. Real catalogue/candidate files, observation dates, operational storage, page design and current public content are unchanged. No push or deployment occurred.

**Commit message:** `Clarify unconfirmed offers after successful store checks`

## 2026-12-04 · 68 · Recheck discovery coverage and page metadata without inventing new offers

**Coverage evidence:** The read-only Epic audit at **2026-12-04 00:23:12.962 UTC** completed successfully: two GamerPower PC-game leads, one featured official giveaway, one covered game and one lead still requiring official verification. Strange Antiquities matches both the official featured feed and the existing catalogue. MAFIA HOTEL remains unconfirmed for the US market; its third-party deadline did not become official evidence. No challenged product endpoint was retried, and this audit did not renew the public catalogue.

**Competitor review:** [FreeToKeep's homepage](https://freetokeep.gg/) and [Steam](https://freetokeep.gg/steam), [Epic](https://freetokeep.gg/epic) and [GOG](https://freetokeep.gg/gog) pages returned HTTP 200 at **00:23:25 UTC**. Steam still listed no current giveaway; the qualifying confirmed games remained Strange Antiquities and Overclocked. Epic's December 10 reveal still supplied no game identity. [IndieGameBundles' temporary-free list](https://www.indiegamebundles.com/category/free/temporarily-free/) returned 200 at **00:23:26** with no newly qualifying article. Mobile games, keys, subscriptions and games becoming paid did not justify additions. These checks establish coverage of the inspected pages, not exhaustive coverage of the stores.

**Separate on-page audit:** Re-read Google's guidance on [structured-data content](https://developers.google.com/search/docs/appearance/structured-data/sd-policies) and [canonical consistency](https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls). At **01:19:52.209 UTC**, compiled the current Worker and inspected its actual responses in Chrome with JavaScript disabled and external requests blocked. A read-only in-memory database adapter supplied the unchanged real catalogue; any background write was treated as an error. All **17 sitemap pages** returned 200 with one H1, unique titles/descriptions and matching canonical/Open Graph URLs. Share descriptions matched page descriptions; game names, summaries and breadcrumbs matched their JSON-LD. Current keep/trial and ended metadata matched their recorded state, with no invented price offers or aggregate ratings.

All **16 non-root slash redirects**, **17 tracking-query variants**, **two archive-filter variants** and **two missing-page responses** also matched the existing URL policy. Missing pages returned 404/noindex without canonical or structured data. This was a local response audit, not evidence of Google indexing or rich-result eligibility. No defect justified new copy or markup, and no additional persistent tests or rebuild were needed for a documentation-only change.

**Scope:** This research record only. Catalogue bytes, source verification times, candidates, operational storage, source code and page design are unchanged. The ignored audit artifacts contain the detailed results. No push or deployment occurred.

**Commit message:** `Document giveaway coverage and page metadata audit`

## 2026-12-04 · 69 · Refresh due observations and verify recovery from an actual Epic connection failure

**Actual source check:** The due all-store check began at **2026-12-04 01:20:42.735 UTC**. Nine requests returned HTTP 200, covering Steam discovery and its two tracked trials, plus GOG's configuration, giveaway and product. The Epic featured-feed request failed with `fetch failed` at **01:20:49.124**. The saved result correctly advanced Steam/GOG observations, retained the previous Epic events and reveal evidence, and recorded one failed Epic attempt without advancing its successful-check time or the catalogue's complete-success timestamp. No candidate or campaign was added.

**Partial-result validation:** Replayed all ten captured outcomes with network requests replaced locally. The resulting catalogue exactly matched the saved partial result and used exactly the captured request set. Epic records, announcements, publisher evidence, review captures and candidate-file bytes were unchanged. Private health reported only Epic as degraded. Homepage/Epic renders showed “Awaiting a fresh check from Epic Games Store”; Steam/GOG did not. All four RSS outputs remained byte-identical to the previous catalogue at the same instant, with **2 / 0 / 1 / 1** current keep items. The still-fresh Epic offer retained its original evidence date rather than being silently renewed or removed.

**Scoped recovery:** After about two minutes, ran the existing local `--store epic` command once. Its sole official-feed request returned HTTP 200 at **01:22:50.319**, recording a new successful observation at **01:22:48.920**. An offline replay matched the recovered catalogue exactly. Steam/GOG records and source health stayed byte-equivalent to the preceding partial result; reviews and candidates were untouched. Epic's failure state cleared. The complete-success timestamp remains **00:04:27.892**, correctly distinguishing this recovery from another successful all-store run.

**Final validation:** Compared with the catalogue before this round, exactly **16 leaf observation dates** changed; campaign identity, eligibility, claim destinations and deadlines did not. All **360 tests**, the build and diff checks passed. The restarted preview returned 200 for the homepage, three store pages and both current keep details, with claim counts **2 / 0 / 1 / 1 / 1 / 1**, no trial actions and no source/fallback warnings. Its public API reports the successful per-store timestamps. The four actual RSS responses remain unchanged, and all **17 sitemap destinations** return 200. The two current keeps remain Strange Antiquities and Overclocked.

**Scope:** Real observation updates and this log. Replay inputs remained separate from source evidence; local operational storage, application code and approved design were unchanged. No push or deployment occurred.

**Commit message:** `Refresh store observations after scoped Epic recovery`

## 2026-12-04 · 70 · Keep the history heading readable when text is enlarged

**Observed problem:** Actual Chrome screenshots showed the homepage's “Recently ended” heading squeezed beside “View archive”. At **320px with 200% root text**, the heading occupied five lines with words broken into fragments; at 390px it occupied three. The initial 24-layout overflow/overlap probe found no geometric overflow, illustrating why visual inspection was still necessary. The same section appears on all three store pages.

**Change:** Allow the direct section-heading row inside offer sections to wrap. At narrow widths the archive link moves below the title instead of consuming its reading width. Keep the existing alignment, typography and text; the already-wrapping related-games section behaves as before. Increment the stylesheet URL version to `section-wrap`. An initial baseline-alignment experiment altered ordinary desktop spacing, so that alignment change was not included.

**Validation:** All **360 tests**, the build and diff checks passed. Actual rebuilt Chrome comparisons covered the homepage and three store pages at **320px, 390px, 768px and 1440px**, with normal and 200% root text: **32 before/after comparisons, 64 layouts**. The enlarged narrow heading now uses two complete-word lines; at 320px with ordinary text it uses one line. All measured heading/link geometry remained identical at 768/1440px and at 390px with ordinary text. No horizontal overflow appeared, claim counts and archive destinations were unchanged, and all **32 keyboard journeys** retained visible focus and the correct keep/store archive filter. Before/after mobile and desktop screenshots were inspected. No persistent test was added merely to assert this small CSS rule.

**Separate claim-flow check:** An independent in-memory three-store fixture used distinct Steam/Epic/GOG deadlines for one game. Across 12 home/detail layouts at 320/390/768px and normal/200% text, 36 focused claim entrances and 72 keyboard/mouse activations retained the matching event, store URL and deadline. Buttons could wrap at enlarged text but remained readable and unclipped. No script error, overflow or external claim request occurred; this check justified no further change.

**Scope and pause:** One CSS wrapping rule, its asset URL version and this log. Catalogue/candidate files, observation timestamps, operational storage, offer rules and approved heading/copy are unchanged. The owner requested a pause after this iteration; stop autonomous work after the local commit and completion checks. No push or deployment occurred.

**Commit message:** `Keep history headings readable with enlarged text`

## 2026-12-04 · User-requested fix · Open historical games at the top of their detail page

**Reported problem:** Clicking a game in Recently ended skipped the detail content and landed at the bottom. Reproduced the owner's Bread and Fred example in Chrome: its link included `#offer-history`, and navigation scrolled to **1298px**, exactly the page's maximum scroll, leaving the game heading above the viewport. This was the historical-link behavior introduced earlier, not a browser or data-refresh failure.

**Change:** Remove that fragment from the shared history-row link, covering homepage, storefront and Archive entries. Update its accessible name to describe opening game details. Preserve the detail page's explicit “View offer history” button and its focusable target, as well as separate campaign-specific status links. Update the existing navigation assertions and maintenance documentation to reflect the owner's preferred entry point.

**Validation:** All **360 tests**, build and diff checks passed. After rebuilding/restarting the preview, **12 actual Chrome journeys** covered both pictured games from home, their storefront and the archive at 390/1440px, including mouse and keyboard activation. Every destination had an empty fragment and `scrollY: 0`. Four explicit history-button checks still reached the history section, and a no-JavaScript list visit also opened at the top. No page errors occurred. Independent source review found no client script that would scroll the new detail visit back to the bottom.

**Scope:** The shared link, accessible wording, existing assertions and documentation only. Catalogue data, evidence dates, styles, scripts and operational storage are unchanged. This was a specifically requested correction while autonomous iteration remained paused. No push or deployment occurred.

**Commit message:** `Open historical game links at the top of detail pages`

## 2026-12-04 · User-requested style update · Clarify breadcrumb hierarchy

**Change:** Replace the plain slash-separated breadcrumb with a shared ordered trail on game details and How we verify. Use smaller muted parent links, fine decorative chevrons and a brighter semibold current-page label. Keep each separator with its following item when wrapping, allow long names to wrap fully, and retain visible keyboard focus and hover underlines. Names, link destinations, current-page semantics and the existing structured breadcrumb data remain unchanged. The stylesheet URL version is now `breadcrumb-trail`.

**Validation:** All **360 tests**, build and diff checks passed. Actual rebuilt Chrome checks covered Bread and Fred, the longer Overclocked title, a Steam trial and How we verify at **320/390/768/1440px**, with normal and 200% root text: **32 layouts**. Parent destinations, current labels and ordered item counts were correct; every breadcrumb link could receive visible keyboard focus. Decorative chevrons are hidden from assistive technology. No clipped current label, horizontal overflow or script error occurred. Mobile, desktop and enlarged long-title screenshots were inspected. Existing SEO tests continued to verify visible/structured breadcrumb agreement; no implementation-mirroring test was added for the styling.

**Separately requested brand review:** Checked the current homepage title, approved H1, visible Dropweek name, `WebSite.name` and `og:site_name` against Google's [SEO Starter Guide](https://developers.google.com/search/docs/fundamentals/seo-starter-guide) and [site-name guidance](https://developers.google.com/search/docs/appearance/site-names). The page title already expresses free PC game giveaways and the three stores; brand fields consistently use Dropweek. Google's guidance does not justify renaming solely to insert keywords. The judgment that “Dropweek” does not immediately explain free-to-keep games, and suggests a weekly cadence, is a branding inference rather than measured search-performance evidence. No brand/domain/title change was made.

**Scope:** Breadcrumb markup, styling, asset version and this record only. Catalogue, source evidence, application behavior and operational storage were not changed. Autonomous iteration remains paused; no push or deployment occurred.

**Commit message:** `Refine breadcrumb hierarchy and responsive styling`

## 2026-12-04 · User-requested size adjustment · Enlarge breadcrumb text

**Change:** Increase breadcrumb text from `0.8rem` to `0.9rem` (**12.8px → 14.4px** at the normal root size), following the owner's request for slightly larger text. Keep the new chevrons, parent/current hierarchy and wrapping behavior. Update the stylesheet URL version to `breadcrumb-size` so the local rebuilt preview loads the adjustment.

**Validation:** All **360 tests**, build and diff checks passed. Actual Chrome checks covered Bread and Fred and the longer Overclocked title at **320/390/768/1440px**, with normal and 200% root text: **16 layouts**. Computed breadcrumb text measured 14.4px/28.8px as intended; all labels remained readable, parent links retained visible keyboard focus, and no horizontal overflow, text clipping or page error appeared. Mobile and enlarged long-title screenshots were inspected.

**Scope:** One font-size value, stylesheet version and this record. The separate brand-name discussion has not changed the site's name, domain or metadata. Catalogue data and operational storage are unchanged. Autonomous iteration remains paused; no push or deployment occurred.

**Commit message:** `Increase breadcrumb text size for readability`

## 2026-12-04 · User-requested rename · Adopt Games ToKeep

**Change:** Apply the owner's exact chosen name, **Games ToKeep**, to header/footer links and accessible names, page titles, verification and history copy, error pages, homepage `WebSite.name`, Open Graph site name, default sharing descriptions, RSS channel titles and the legacy calendar producer label. Replace the old angular mark with an orange G in the shared brand, favicon and editable share-card source; render the local 1200 × 630 PNG again. Version stylesheet, icon and sharing-image URLs as `games-tokeep` while retaining the underlying asset paths. Ease wordmark letter spacing and allow it to wrap at the space when text is enlarged. Keep the requested 14.4px breadcrumb size.

**Validation:** All **360 tests**, build and diff checks passed. Actual Chrome checks covered home and Bread and Fred at **320/360/390/768/1440px**, with normal and 200% root text: **20 layouts**, with no horizontal overflow, clipped brand/navigation text or page errors. Header/footer brand links retained visible keyboard focus. Checked **18 local pages**, including all tracked game routes and a 404, plus **four RSS channels**, for consistent branding. Header/footer home links and Archive navigation worked, and a Recently ended visit still opened the detail page at scroll position zero. Inspected desktop, mobile, enlarged-text and share-card screenshots. Independently verified versioned and original sharing-image paths and the new icon return 200 with the correct MIME type and source bytes; existing SEO tests verify the HTTPS share metadata and homepage site-name record.

**Scope:** A local public-brand change, not a domain or deployment migration. Preserve Cloudflare resource names, package and virtual module identifiers, maintenance credentials/header and derivation salt, browser history state key, calendar UIDs and RSS GUIDs. Historical log entries retain the brand used at the time. Catalogue data, source observation dates, approved homepage heading/intro and operational storage are unchanged. Autonomous iteration remains paused; no push or deployment occurred.

**Commit message:** `Rename public brand to Games ToKeep`

## 2026-12-04 · User-requested expansion · Historical giveaways and claiming guides

**Request:** Add reliably sourced historical free-to-keep games and useful claiming guides, locally only. This is a finite owner-requested task; the autonomous iteration loop remains paused.

**Historical content:** Add **10 game detail pages** from official store/publisher announcements: Steam's Left 4 Dead 2, Half-Life 2 and Warhammer: Vermintide 2; Epic's Subnautica, Among Us, Frostpunk and DEATH STRANDING standard edition; GOG's Syberia, Syberia II and Metro: Last Light Redux. The two Syberia games belong to one paired promotion. Each record links its announcement and product evidence, supplies an original game synopsis, preserves date-only boundaries when no hour was published, and labels the retrospective source-review date separately. Keep the unusual L4D2 installation requirement and distinguish game editions and wider-sale deadlines. Nine games have actually observed official artwork URLs; the remaining page uses the existing text layout.

**Evidence limits:** Four Epic historical announcements were reviewed through the official pages' search-index text; direct requests to three announcement pages returned 403 and were not bypassed or retried. This is explicitly noted in those detail pages and `docs/history-epic-sources.md`. Steam/GOG research, source dates, staff authorship and product identities are documented in `docs/history-steam-gog-sources.md`. No past offer was given a fabricated `verifiedAt`, price or regional guarantee. Modern artwork does not claim to be a capture of the original promotion. Contradictory Control dates and unresolved GTA V edition mapping were excluded.

**Integration:** Separate bundled historical JSON augments public catalogue reads, including existing databases, without writing or renewing live catalogue state. Saved campaigns win over duplicates. Match campaigns using the product URL, offer type and normalized precise cutoff; GOG homepage claim banners and equivalent UTC/millisecond spellings do not create duplicate rows, while date-only evidence and distinct types remain separate. Historical records stay ended, outside current claim actions, RSS and Recently ended; their page views can be counted but claim/play signals are rejected. New historical details put the game description and evidence before current-game recommendations. Update the verification explanation and archive empty-state expectations accordingly.

**Guides:** Add `/guides/` and four sourced articles covering Steam, Epic and GOG claiming plus free-to-keep/free-to-play/trial distinctions. Readers can check the included edition, complete a zero-price claim, verify library ownership and troubleshoot an expired or paid listing. Add a primary navigation entry, contextual store-page links, accessible section contents, related guides, official references, canonical/share metadata, breadcrumb data and sitemap URLs. These static pages work without catalogue storage or browser JavaScript. Their design reuses the site's orange rules and existing typography. Guide evidence is recorded in `docs/guide-sources.md`.

**Validation:** All **366 tests**, build and diff checks passed. New regression coverage exercises retrospective eligibility, additive/non-mutating integration, deduplication across deadline spellings and GOG claim destinations, analytics separation, real public routes, guide metadata, HEAD/redirect/404 semantics and unavailable-storage behavior. Actual Chrome verification covered **32 sitemap pages**, **48 layouts** across 320/390/768/1440px and normal/200% root text, six navigation journeys including no-JavaScript use, and successful decoding of all nine new artwork URLs. No horizontal overflow, clipped tested content or page error occurred. Archive search opened L4D2 at the top; the explicit history link and guide contents focused their headings. Desktop/mobile guide and historical-page screenshots were inspected. The final rebuilt/restarted preview reports **21 games** (14 keep / 7 trial), **32 content URLs**, and passes the route smoke check. Local test/browser artifacts are under ignored `.sites-runtime/history-guides-*` paths.

**Scope:** No live-source refresh, source timestamp change, operational database write, Cloudflare configuration change, Git push or deployment. The catalogue seed and candidate queue remain unchanged. The local preview serves the updated build.

**Commit message:** `Add sourced giveaway history and claiming guides`

## 2026-12-04 · User-requested audit · Check three-store giveaway coverage

**Request:** Audit Steam, Epic and GOG for confirmed missing current free-to-keep games, add only supported omissions locally, and do not push or deploy. This is a bounded user-requested task; the earlier autonomous iteration remains paused.

**Evidence and result:** Current-source observations around **05:34–05:39 UTC** compared SteamDB, FreeToKeep, GamerPower and Indie Game Bundles with official Steam products/developer announcements, Epic's US promotions feed, and GOG's US homepage configuration, giveaway section and news. Found **zero confirmed eligible omissions**. Strange Antiquities and Overclocked are already recorded; no new currently eligible Steam base-game offer was established. The [combined report](audits/2026-12-04-three-store-coverage.md) links separate per-store decisions, source times and access limits. MAFIA HOTEL still lacks complete current US evidence; potentially upcoming Steam promotions and restricted resources were not treated as verified current claims. No blocked resource was bypassed.

**Coverage explanation:** FreeToKeep's observed 17 live offers break down into 3 direct PC offers, 11 Prime offers, 2 mobile-platform offers for one game and 1 Stove offer. Two of the three direct PC games match the catalogue; the remaining one is MAFIA HOTEL. SteamDB's anomalous title points to Counter-Strike 2, currently free to play. The developer of I Missed the Apocalypse confirms retained ownership for players who add it before its announced transition to paid on January 12, 2027; this is documented as a possible separate category rather than silently widening the existing normally-paid-giveaway scope.

**Changes:** Add four dated audit reports and a README entry point. Record discovery leads, exclusions and missing evidence without manufacturing new catalogue entries, refreshing old verification dates or confusing expired history with current availability. Detailed JSON and selected raw observations are retained under ignored `.sites-runtime/coverage/user-audit-*` paths; other temporary response paths are identified in the reports.

**Validation:** Classification counts match all Steam/Epic report rows; GOG reports no insertion candidate. The Steam audit's cache-only parser replay rejects the F2P and DLC examples without mutating its in-memory catalogue. At **05:43:20 UTC**, local API and all four RSS channels match the expected current coverage: **2 total, Steam 0, Epic 1, GOG 1**. The public catalogue still has 21 game records including history. Checked all five relative links in the four audit reports and confirmed source verification times, tracked live/history JSON, empty candidate queue and runtime files remain unchanged. Diff whitespace checks pass. This documentation-only change does not require rebuilding the unchanged site or repeating the prior full test suite.

**Scope:** No catalogue insertion, source refresh, local/remote database write, Cloudflare change, Git push, deployment or new recurring task.

**Commit message:** `Audit three-store free-to-keep coverage`

## 2026-12-04 · User-requested expansion · Include free-before-paid offers

**Request and evidence:** Expand the permitted scope to full games that are free before a published move to paid, and add I Missed the Apocalypse locally. Ordinary official US product, appdetails and Steam News reads completed at **05:48:41–05:48:42 UTC**. The developer promises that people who add app **4901850** to their Steam library before **January 12, 2027** retain the game and its updates. No cutoff hour/timezone or installation requirement is announced. The store entry is **Play Game** and separately lists a **Bork One** third-party account requirement. The [source record](free-before-paid-sources.md) distinguishes observed terms, identity, artwork and access limits; no game was claimed or installed.

**Data and eligibility:** Add one `category: "keep"` campaign with `offerType: "free-before-paid"`, publisher verification, a first-verified start, date-only `endDate` and `deadlineTimezone: "unannounced"`. Retain actual evidence/facts timestamps, supported Windows/co-op facts, observed official artwork, an original synopsis and practical instructions. Do not invent a previous price, future USD price, 100% discount or Add to Library button. Other campaigns, historical data, source health, catalogue-wide check time and candidate queue remain unchanged. Publisher evidence still expires after 24 hours; automatic F2P discovery cannot publish or renew the retention promise.

**Display:** Label this type **Free before paid** on the homepage, Steam page, detail hero, history and RSS. Display **Goes paid Jan 12, 2027 · Time unannounced**, without an hourly countdown. The detail instructions require confirmation in the Steam library before January 12, distinguish a wishlist entry, report Steam's additional-account notice and link the publisher announcement. Status/history search metadata retains the subtype and describes the scheduled price change without claiming a later live price was checked. Update the homepage introduction, verification explanation and two relevant guides to reflect the expanded scope; standard giveaways retain their existing classification and instructions.

**Unknown deadline handling:** Keep the published date unchanged. When no timezone is announced, an internal uncertainty window disables claims as soon as the date could begin anywhere and lasts until that date has ended everywhere. These are conservative eligibility boundaries, not asserted official hours. The Worker publishes the matching next-change boundary so an open page removes claim actions and instructions before reloading. Existing precise deadlines and legacy dated campaigns retain their behavior.

**Validation:** All **373 tests** passed and the Worker build succeeded with 16 local assets. New regression coverage exercises F2P discovery/approval rejection, preservation of publisher evidence, 24-hour expiry, unknown-timezone boundaries, real HTTP routes, client refresh metadata, RSS exclusion, historical links and subtype rendering/metadata. Actual Chrome checks passed **40 layouts** across 320/390/768/1440px at normal and 200% root text, six affected routes, homepage-to-detail navigation, no-JavaScript claiming instructions, and all four RSS feeds. The official detail screenshot decoded at 1920 × 1080. No horizontal overflow, clipped checked content or script error occurred. Final account-notice wording was rechecked in the rebuilt preview at 390/1440px. Local API now has **22 game records**, sitemap **33 URLs**, and current RSS **3 offers: Steam 1, Epic 1, GOG 1**. Artifacts are under ignored `.sites-runtime/free-before-paid-*` paths.

**Scope:** Local code, seed data, guides and evidence documentation only. Rebuilt and restarted the local preview. Its catalogue table remains empty and reads the bundled seed; no catalogue database merge, remote D1 write, unrelated source refresh, Git push or Cloudflare deployment occurred. The prior autonomous iteration remains paused.

**Commit message:** `Add publisher-verified free-before-paid offers`

## 2026-12-04 · User-requested style fix · Align giveaway cards

**Problem:** The two ordinary homepage cards left an unused third column and had different heights. Long titles and the extra free-before-paid explanation shifted the store labels, dates, claim buttons and detail links out of alignment.

**Change:** Use auto-fit columns so the visible cards fill the available row, and stretch cards to the same height. Ordinary single-offer cards share natural-height image, title, metadata, deadline, action, summary and detail-link rows through CSS subgrid; titles can wrap without truncation or fixed-height clipping. Single-card horizontal layouts and multi-store cards retain their content flow, with detail links anchored at the bottom. Mobile cards stack normally. Bound claim-button width and allow wrapping at narrow widths with enlarged text. Keep the extra retention explanation on the game detail page, alongside the complete claim conditions; list cards still display Free before paid and the announced date. Version the stylesheet as `card-alignment`.

**Validation:** All **373 tests** passed, build succeeded, and diff checks passed. Real Chrome checks covered **44 layouts**: the live homepage at 320/390/680/681/768/920/1024/1280/1440/1920px with normal and 200% root text, plus isolated long-title, single-card, missing-art/summary and multiple-store fixtures. Parallel single-offer cards have aligned title, metadata, date, action and detail-link positions and equal bottoms; no unused trailing column, horizontal overflow or clipped tested controls remained. Keyboard navigation opens the detail page at the top with all conditions intact; the card layout also works without JavaScript. Desktop, enlarged-text and mobile screenshots were inspected. Browser artifacts and the test log are under ignored `.sites-runtime/card-layout-*` paths.

**Scope:** Local styles, rendering, the existing rendering assertion and this log only. No offer data, deadlines, verification dates, database, Git push or Cloudflare deployment changed. The rebuilt local preview serves the correction.

**Commit message:** `Align giveaway cards and remove empty grid columns`

## 2026-12-04 · User-requested growth support · Scale cards and automatic intake

**Problem:** The previous style check concentrated on the two visible ordinary cards. More games, multiple store editions and a busier discovery queue needed explicit coverage. Hourly checks delayed new offers, and a failing independent Steam source blocked publication of otherwise fully verified new games.

**Changes:**

- Keep the featured game and deadline ordering, then use responsive one/two/three-column rows. One or two ordinary cards fill their row; incomplete final rows in a longer list retain the established column widths. Align each visual row's first-store title/metadata/date/action/footer tracks even when another card has additional store editions. Preserve natural wrapping, missing-art behavior, detail links and lazy loading.
- Configure the Worker to check the three official sources every 15 minutes (UTC minutes 7/22/37/52). Independently verified Steam discoveries can publish during a partial failure; failed evidence and overall failure reporting remain accurate. New saved events immediately produce the existing homepage/store/detail/RSS/sitemap views without a rebuild, with stable campaign IDs.
- Persist an hourly, private Epic discovery queue alongside the D1 catalogue snapshot, supplementing the official featured feed. Candidates and resolved URL mappings are each bounded to 50 records, with at most 10 allowlisted HEAD inspections per pass. Stable cursors prevent oversized feeds from starving later leads. Only official checks can establish a public giveaway; queue timestamps and third-party date text never renew offer evidence. Failures preserve the previous queue, and missing leads are marked not-seen rather than declared expired.
- Share a maximum of 45 external requests per Worker refresh across stores, reviews and discovery, with automatic redirects disabled and a margin for database work. Keep the existing per-pass Steam discovery budget; rotate tracked checks across scheduled windows and prioritize new discovered apps to avoid a fixed-list tail starving when the request budget is reached. Ordinary Steam requests no longer send an artificial age cookie; access gates remain failed evidence checks.
- Read fresh page data after at most five minutes when no earlier expiry boundary applies. Preserve exact expiry and unknown-deadline handling. Suppress only the page-view signal caused by an automatic reload with a one-time same-path history marker; normal navigation, manual reload and claim analytics remain intact.
- Add authenticated discovery status and compact refresh-log summaries; strip private discovery state from the public API, including legacy catalogues. Update the verification page, README and CSS/JS asset versions.

**Validation:** All **404 tests** passed, `npm run build` succeeded with 16 local assets, and `git diff --check` passed. Chrome layout QA covered **96 combinations** of 0/1/2/3/4/6/9/12 games, six viewport widths and normal/200% text; all passed without overflow or row-alignment failures. Temporary fixture promotions never entered the real catalogue. Separate live-preview checks at 1440/768/390px confirmed the current three games, responsive columns, new asset versions and five-minute refresh boundary; desktop/mobile screenshots were inspected. A real Chrome automatic reload did not add a page view, while a later manual reload did. In-memory D1 integration checks simulated two 15-minute ticks adding verified Steam/Epic/GOG games from three to six without rebuilding, verified their home/detail/RSS/sitemap routes, duplicate suppression, partial-failure publication and private discovery isolation. Under a six-request cap, 25 tracked Steam apps all received complete checks across 25 ticks while each new discovery published. Epic overflow tests rotated all 70/100/130 failed leads within 7/10/13 hourly passes, with feed order changing. Evidence is in ignored `.sites-runtime/scaling-layout-*` and `.sites-runtime/scalable-intake-*` artifacts. No real source refresh or catalogue/database write was performed.

**Limits:** Official-feed polling does not guarantee complete store coverage or a strict 15-minute publication time. Source failures, bounded queues and non-featured or publisher-specific evidence can require later checks or manual review. Manual free-before-paid evidence still expires after 24 hours. No notification service or local background scheduler is installed. Source evidence dates, catalogue files and existing preview/production snapshots remain untouched. This configuration is local until an authorized deployment; no push or Cloudflare deployment is part of this iteration.

**Commit message:** `Scale giveaway grids and speed up verified game intake`

## 2026-12-04 · Authorized release correction · Enable Workers redirect rejection

**Release evidence:** The owner authorized publication. Commit `eef2dab8ec2f00264cd513b4563b4b178fa34dd4` passed GitHub Verify run `47289387892` and Cloudflare build `1d02af84-3653-411b-b26c-56854f16c77d` (Worker version `3a6b513d-e226-4613-8629-677674435393`). The release owner verified the custom origin `https://www.freesteamgames.now/`, three claimable games including I Missed the Apocalypse, its deadline/conditions, four guides and 16 ended archive offers. D1 migrations were present. A guarded increment changed revision 21 to 22 and 11 events to 12 while preserving newer Starship evidence, source health, candidates and existing check times; separate ignored release evidence records the backup bookmark and field checks.

**Observed failure:** The first new scheduled attempt at `2026-12-04T07:37:37.587Z` saved revision 23 with all three stores failed. The runtime rejected `redirect: "error"` before sending a source request: “Invalid redirect value. Use "follow" or "manual". To use "error", enable the fetch_redirect_error compatibility flag.” Node-based tests accepted that fetch option and did not exercise this Workers compatibility requirement. Prior successful evidence and the 12 catalogue records remained saved.

**Fix:** Add only `fetch_redirect_error` to `wrangler.jsonc` compatibility flags while retaining the existing `2026-11-01` compatibility date and fail-closed request policy. Cloudflare's [official compatibility reference](https://developers.cloudflare.com/workers/configuration/compatibility-flags/#reject-redirects-in-fetch) specifies that the flag becomes the default on 2026-12-22; earlier dates must opt in. Do not follow redirects or weaken the guarded request behavior. Add a deployment-contract regression tying the actual refresh fetch mode to the required effective configuration.

**Runtime verification:** The project's installed workerd `1.20261129.1` does not recognize the new flag. An isolated official workerd `1.20261202.1` was installed under ignored `.sites-runtime/release/runtime-check/`, without changing project dependencies. Real Miniflare/workerd smoke tests confirmed a normal 200 source request succeeds, a 302 fails with TypeError without fetching its target, and an explicitly manual HEAD still exposes its Location. A second runtime with the flag disabled reproduced the exact release failure before any upstream request. Both runtime tests passed. The smoke file is `.sites-runtime/release/workers-redirect-runtime.test.mjs`; it uses the isolated binary through `MINIFLARE_WORKERD_PATH`. It is kept outside the normal Node suite because the pinned older workerd cannot launch with the new flag. The existing `npm run dev` uses the Node preview and remains available; local Wrangler emulation needs a runtime that recognizes the flag.

**Validation:** All **405 Node tests** passed, both isolated real-Workers runtime tests passed, `npm run build` succeeded with 16 local assets, and `git diff --check` passed. This correction does not change source classification, source observations, the incremental synchronization SQL or its evidence dates. The compatibility fix is committed locally for the release owner to push; production recovery still requires a new successful scheduled check after that deployment.

**Commit message:** `Enable Workers redirect rejection compatibility`

## 2026-12-04 · Install the owner-provided Google tag across all pages

**Request:** Add the owner's Google tag `GTM-TPDK3CV2` immediately after the opening `<head>` on every webpage.

**Change:** Insert the supplied asynchronous `gtm.js` loader and `dataLayer`/`gtag('js')` initialization verbatim in the shared HTML shell. Home, store, game, archive, guide, verification and branded error pages inherit one installation. XML, JSON and plain-text endpoints are unchanged. The supplied form matches the current [Google tag installation documentation](https://developers.google.com/tag-platform/gtagjs); no additional tag ID, destination, config command or custom event was invented.

**Validation:** All 405 existing tests and the build passed. A temporary check against the built Worker with an in-memory D1 verified 35 HTML routes plus the 503 page have exactly one tag immediately after `<head>`, and sitemap, RSS, catalogue API and robots responses have no tag. The route report is ignored at `.sites-runtime/google-tag-route-check.json`. Google Analytics receipt is not established by HTML installation checks; its destination configuration and realtime data must be verified separately.

**Commit message:** `Add owner-provided Google tag to every webpage`

## Next iteration candidates

1. Keep discovery and announcement coverage tied to actual source changes. Review newly revealed products as games only when their identity, PC platform, price and license are verifiable.
2. Continue looking for complete official US evidence for uncovered Epic offers, and use the audited review workflow only when that evidence is available. MAFIA HOTEL remains unverified for the US market.
3. Once deployment is authorized, confirm the production domain, Search Console coverage, and an external check of the private health endpoint; none is implied by local verification.
4. Use actual page/store/game engagement and search queries after launch to decide which content deserves expansion. Keep source-based notes useful and avoid near-duplicate keyword pages.
5. Use actual image requests for newly tracked games to decide whether more verified full/thumbnail pairs are worthwhile. Check decoded widths and image identity before adding a responsive profile.
