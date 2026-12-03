# Dropweek · Free PC Game Giveaways

An English-language tracker for normally paid PC games offered free to keep on the US Steam, Epic Games Store and GOG storefronts. The homepage lists confirmed giveaways in deadline order. Store pages live at `/steam/`, `/epic/` and `/gog/`. Each tracked game has a permanent `/game/<slug>/` page with official links and promotion history. Free trials have their own filter in the archive. HTML renders on the server and exact times switch from UTC to the visitor’s time zone in the browser. The app stores daily aggregate page views, store clicks and calendar downloads.

Subscribe to `/giveaways.xml` for all stores or use `?store=steam`, `?store=epic` or `?store=gog`. Each RSS item represents one verified live giveaway on one store.

## Local preview

Use Node.js 24 LTS, selected by `.nvmrc`. Run `npm ci`, `npm run build`, and `npm run dev`. Open the printed localhost address. Rebuild and restart after editing the source. Run `npm test` for classification, calendar, refresh, and HTTP regression coverage. The local SQLite database lives in the ignored .sites-runtime directory and remains separate from hosted D1.

## Automated verification

The `Verify` GitHub Actions workflow runs on pull requests, pushes to `main`, and manual dispatch after the workflow is pushed. Its `verify` job uses the Node version in `.nvmrc`, installs the lockfile with `npm ci --no-audit --no-fund`, runs `npm test`, then builds the Worker with `npm run build`. The job has a ten-minute limit and read-only repository permissions; official checkout/setup actions are pinned to reviewed commit SHAs.

These checks report regressions and build failures. They do not publish the site, refresh the catalogue, apply D1 migrations or require Cloudflare credentials. Cloudflare's dashboard deployment remains a separate integration and is not blocked by this workflow alone. The workflow has only been prepared locally; an actual GitHub run and any required-check rules must be verified after an owner-authorized push.

## Deploy on Cloudflare Workers

Connect this repository to the `freesteamgames` Worker with `main` as its production branch. Use the repository root for the build. Leave the dashboard build command empty, and set the **production deploy command** to `npm run deploy`. Wrangler runs `npm run build` through the build command in wrangler.jsonc, then uploads the ES module at `dist/server/index.js`. The module serves its own CSS, images and other assets.

The deploy script also applies pending SQL migrations from `drizzle/` to the `DB` binding. Wrangler provisions or reuses `freesteamgames-db` in your Cloudflare account. The build token needs permission to deploy Workers and edit D1. A Worker deployed with the dashboard default `npx wrangler deploy` can initialize empty D1 tables on its first scheduled check. Use `npm run deploy` in production so that future schema migrations are applied too. Preview builds should retain the dashboard's preview command.

The Cloudflare Worker has its own D1 catalogue. Its Cron Trigger runs at seven minutes past each hour UTC and checks the three stores independently. Epic and GOG retain their previous records and verification dates when their source cannot be read. Steam preserves successful official checks of existing games even when an independent discovery feed or another game check fails; a failed game check retains that game’s earlier evidence. An incomplete Steam pass does not advance its store-wide check time or automatically publish new candidates. The catalogue API exposes per-store check times and status. Store buttons are shown only for active offers verified in the last 24 hours. The scheduled check uses its D1 binding and requires no maintenance key.

Open tracker, archive and game pages align countdowns and refresh boundaries with the server's render time, using elapsed browser time instead of trusting the device clock. They check every 15 seconds while visible and when a page is restored. A detected clock adjustment or sleep-related timing gap requests a fresh page; old claim actions are removed while it reloads. The archive also withdraws its old current/upcoming status lists during a pending refresh. Home and store pages refresh when their displayed source evidence reaches the 24-hour limit. Reloading reads the catalogue and does not renew any source observation. Dates continue to use the visitor's local time zone.

Archive searches are reapplied when a browser restores form values after Back/Forward navigation. The current query is kept in that page's browser history entry when leaving or refreshing, with the store/type query string identifying its scope. Counts, rows and the no-results message are restored together; clearing the search is preserved too. The search text is not added to URLs, sent to analytics or stored in localStorage. If history state is unavailable, filtering still works with the input value the browser provides.

## Source health

`GET /ops/status` includes per-store health and refresh diagnostics. `GET /ops/health` returns HTTP 200 only when all three sources are healthy, or HTTP 503 when any source is degraded, stale, unknown, or the catalogue database is unavailable. Both require the existing `X-Dropweek-Key` maintenance header and a configured `DROPWEEK_WRITE_KEY` secret; unauthenticated requests return 401. Never commit that secret or put it in a URL.

Health includes the last successful check, last attempt, consecutive failures, first failure time, and bounded error messages. A successful check clears the failure history. Checks older than three hours are stale for operations; the separate public claim eligibility window remains 24 hours. Invalid or future timestamps cannot report healthy. Historical snapshots without failure counts start counting from the next actual failure. The public catalogue API exposes only the existing check timestamps and success flags, not private error diagnostics.

Worker observability records a compact `catalog_refresh` result after a scheduled update is saved, with per-store status and failure counts. Request invocation logs are disabled and query strings are redacted. This configuration takes effect only after deployment. A missed cron run produces no failure log: a separately configured monitor must poll the authenticated health endpoint to detect it. No email, chat, or external alert service has been connected by this change.

## Manual evidence review

The authenticated `/ops/status` response also contains `manualReviews`. It reports publisher-verified and editorial offers whose evidence must be reviewed by an operator, including upcoming announcements. `fresh` describes the evidence age, not current claim availability; check the separate `windowState`. `reviewDueAt` is the original verification time plus the existing 24-hour evidence window, not the game's claim deadline. Ended campaigns and offers taken over by the automatic Epic feed leave this report.

Expired or invalid evidence, unconfirmed offers and invalid store links are marked `needs-review`. A withdrawal recorded by the audited Epic workflow is listed as `withdrawn` without a new review deadline; its newer withdrawal observation never renews the old free-offer evidence. Items needing review come first, with at most 100 returned. Summary counts cover all matching records, and `truncated` indicates when the list is incomplete. `/ops/health` retains its separate automatic-source health meaning.

To inspect a local catalogue without starting the server or contacting any store, run:

```sh
npm run audit:reviews
npm run audit:reviews -- --catalog /absolute/path/catalogue.json
```

The default input is `data/catalog.json`, independent of the local preview database or production D1. The command prints JSON and performs no writes. Exit codes are 0 when no listed evidence currently needs review, 1 when review is required, and 2 for invalid input or a read failure. Review the official source before using the existing review workflow to update evidence; reading this report never changes verification dates.

## Keeping offers accurate

Official-store claim links must identify the listed product. Steam URLs must agree with every supplied app ID; explicit product claim links on all three stores must match the recorded store product across language/query variations. GOG's official homepage giveaway banner remains a supported non-product destination. Mismatched or malformed links make availability unconfirmed and are excluded from claim actions and RSS, even if another check recently verified the game. This validation does not automatically rewrite saved links or replace source verification.

Steam discovery uses GamerPower’s Steam game API and featured promotions on the US Steam store. Steam package metadata verifies a time-limited free-to-keep license or a free weekend. The publisher-only Friend Pass record retains its own verification date. Unknown cutoff hours are displayed as dates.

Pending Steam checks run in order of their last actual attempt, or their first-seen time if never checked. Repeated negative leads rejoin at their new arrival time, allowing older failed requests to retry. Each pass inspects at most six distinct new apps and resolves at most six unknown GamerPower redirects; existing tracked offers are rechecked independently. Multiple known leads for one app share its attempt time even when the official request fails. Every published offer still needs a successful official check, and an incomplete pass does not automatically publish new offers.

Unknown Steam visibility, mismatched app identities, malformed trial windows and incomplete free-license prices, deadlines or conditions count as failed checks. They retain the previous offer and its original verification time rather than recording a withdrawal. Explicit invisibility, country restrictions, non-base-game metadata, paid or conditional licenses and valid expired windows can still rule out an offer. A failure for one app does not discard independently successful checks of other apps.

Publisher-reviewed access and Steam store licenses have independent campaign records. Discovery and explicit approval never renew a publisher record using store evidence. A new store record shares the existing game page while retaining its own source, dates and stable ID; a conflicting generated ID receives an unused suffix. For the same Steam game, a currently valid store keep offer supplies the claim action, guide and RSS entry ahead of overlapping publisher keep evidence. Both records remain in history and publisher review deadlines remain independent. If the store offer becomes unavailable, the publisher entry must still pass its own freshness and eligibility checks. Friend Pass and ordinary free-weekend trials remain separate options.

Epic uses the official US free-games promotions feed. A live giveaway requires a normally paid PC base game, a zero current price and a matching fully discounted promotion window. Upcoming offers require a fresh live-price check after they start. Their regular price and US currency must also be known when announcing them. Fully discounted feed windows require real, ordered timestamps with explicit timezones; incomplete dates or discount evidence fail the check instead of creating guessed times. Publisher-reviewed date-only terms retain their separate date-only behavior. If an otherwise eligible current giveaway lacks usable price evidence, the source reports failure and retains earlier records without renewing them; an explicit paid price can withdraw the offer. For an otherwise current or upcoming giveaway, missing or malformed eligibility fields and unusable product identities also fail the source check; they cannot establish a withdrawal or publish a new game. Explicit key-only, mobile-only, non-base-game or inactive classifications still exclude the offer. Ordinary, expired and partially discounted rows do not require giveaway qualification. Coverage follows the featured promotions feed. GOG uses its public US homepage giveaway sections and confirms the product’s regular USD price and installable base-game type against GOG product metadata. Some GOG promotions are claimed from the homepage banner, even when the product cart shows the regular price. If GOG publishes only an end time, the first successful observation is recorded as the first verified date.

GOG keeps the product/section `sourceOfferId` separate from each observed giveaway window's public ID. A matching window can be updated while its recorded deadline is still in the future, including deadline corrections or recovery from a temporary missing banner. Once that deadline has passed, a later observation creates a new window and retains the old history, with a unique ID and the same game URL. The new start is still labelled First verified: these inputs cannot distinguish a newly launched giveaway from an extension observed late. Conflicting active windows or duplicate source rows fail the GOG check without discarding independent updates from other stores.

Epic's explicitly vaulted mystery-game placeholders can supply a reveal schedule, separately from game offers. The same feed request records only supported placeholder metadata and a future fully discounted window; ordinary products, discounts and ambiguous entries do not become reveals. The homepage and Epic page show one compact schedule entry per reveal time, linking to Epic's official free-games page. An unknown game receives no detail URL, claim button, RSS item or sitemap entry and does not change the current game count. A successful feed check replaces this schedule; failure retains its original observation. Entries disappear at the reveal time or after 24 hours without verification, including on an open page. They never become claimable merely because the reveal time arrives. The current parser deliberately supports the observed untagged vaulted placeholder structure; a different format needs review.

For local source curation run `node scripts/refresh.mjs`; add `--discover APPID` to inspect a publisher lead. Review data/candidates.json against the US Steam game and publisher page. Use `node scripts/refresh.mjs --approve APPID --category keep` (or `trial`) to recheck and add the eligible event to the local catalog. Use `--data-dir PATH` for an isolated snapshot. The deployed site's working catalogue and review queue are stored in D1, independently of this local file.

## Game details and store versions

Game detail pages can show operating systems and play modes with an official source link, separately for each store version. Steam reads explicit platform booleans and supported category labels from its existing product request; GOG cross-checks product compatibility against the giveaway section. Generic multiplayer, Remote Play, and a different store's system support do not imply native online play or compatibility for the displayed version. Missing game metadata does not invalidate otherwise verified giveaway evidence.

Facts carry their own `observedAt` date, distinct from offer verification. An Epic editorial review records only the platform facts actually reviewed; a later promotions-feed update preserves that date instead of pretending to recheck game details. A few legacy games without a `facts` field use reviewed, product-specific profiles in `src/game-info.mjs`. An explicit empty or invalid facts field suppresses that fallback. A successful metadata check with no supported facts clears stale details, while a failed source request preserves the earlier dated record.

Minimum memory and storage are separate `requirements` observations with their own source, date and operating-system rows. Steam extracts explicit English Memory/Storage fields from supported platforms' `minimum` requirements in the existing appdetails response; it never substitutes recommended specifications. Unrecognized or ambiguous fields are omitted. A successful empty result clears that requirement capture, and a failed request preserves it. Epic/GOG's current promotion inputs do not provide these fields, so three reviewed product profiles supply them until an explicit requirements capture supersedes them. Updating platform facts or a promotion does not renew those reviews. Across campaigns, the renderer selects facts and requirements independently by the recorded observation time and stable product identity. The page links to full official requirements; memory/storage alone do not establish that a computer can run the game, and storage is not a download-size estimate.

Evergreen descriptions explain the game rather than repeat time-limited access instructions. Active publisher-verified trials link to their official instructions beside the play action. A campaign can also carry manually reviewed plain-text `accessInstructions`, such as which Friend Pass download to use. These notes appear only on its active trial detail, stay out of game summaries and structured data, and are removed alongside the play action when availability or verification expires, including while a replacement page loads. Recheck the publisher's terms and the store's entry point before updating the campaign's evidence. Historical source links remain available in offer history.

Game details can also show **Steam player reviews**, explicitly scoped to Steam purchases across all languages, with off-topic activity excluded. The count, rounded positive percentage and observation time come from Steam's current `IUserReviewsService/GetAppReviews/v1/` interface. Only aggregate counts are saved; review text and reviewer identities are discarded. No review API is called from the visitor's browser, and the numbers are not published as rating structured data. An Epic/GOG page uses a manually reviewed mapping to the exact Steam base game, not a title search; these reviews do not establish identical store builds, features or requirements. Conflicting game identities suppress the section.

Review metadata refreshes independently during catalogue checks for recently verified current/upcoming offers, prioritizing free-to-keep games. Successful observations are reused for 12 hours, unsuccessful attempts wait at least one hour, and each pass makes at most four sequential requests with eight-second timeouts. HTTP 429 stops the remaining batch. Failure preserves earlier dated numbers without affecting giveaway verification or store health. After 24 hours, only the official review link remains; zero reviews never becomes a 0% score. Open game pages remove expired numbers and request a fresh page at that boundary. If a clock change or device sleep makes freshness uncertain, numbers are removed while reloading, with the official link retained. Historical game pages can retain that link without continuing review requests for ended offers.

GOG covers with the standard original content-hash URL use the JPEG size variants published on GOG's official product pages. Cards and detail artwork select 855px or 1710px sources; history thumbnails can use smaller variants. The minimum card resolution accommodates `object-fit: cover` in tall desktop layouts. Other validated image URLs pass through unchanged, and the catalogue and sharing metadata retain the original artwork source. Featured/detail images keep high loading priority; other cards and history images remain lazy-loaded.

Reviewed products can have one official YouTube trailer link beside their game synopsis. The editorial profiles in `src/game-info.mjs` record the exact product, official referring source and observation time. Verify the source's destination before adding or changing a link; do not adopt a competitor's video solely by matching its title. Trailers remain useful after a giveaway ends and do not establish or renew offer availability. Pages link out without loading a player or video metadata, and these links are not published as video structured data.

## Search metadata and navigation

Game titles and descriptions follow the selected offer's actual state: current, announced, awaiting verification or ended. Free-to-keep game breadcrumbs lead to the store's giveaway page; trial breadcrumbs lead to that store's filtered trial archive, where current and past trials are reachable. The visible trail and `BreadcrumbList` use the same labels and destinations. Game canonicals remain stable, filtered archives canonicalize to `/archive/`, and filter URLs are not added to the sitemap.

The HTTPS root homepage declares a minimal `WebSite` record with the existing Dropweek brand and canonical homepage URL. Store pages do not declare separate websites, and HTTP local previews omit this URL metadata. This expresses a site-name preference; it does not guarantee Google's displayed name, snippets, rich results or indexing. Public Search Console verification still requires the deployed property.

## Anonymous engagement counts

The browser sends bounded first-party signals for tracker, archive, and game page views, and for official-store link clicks. Signals include only the known page path and, for a click, its offer ID. The server resolves store/game identity from the catalogue, including clicks from an expired game page to a different recommended game. Query strings, referrers, IP addresses, user agents, cookies, and visitor identifiers are not stored by this counter. DNT and Global Privacy Control are respected on both client and server.

The `0001_activity_breakdowns.sql` migration adds daily UTC aggregates without replacing the original `activity_totals`. `/ops/status.analytics` provides the top 100 action/page/store/game combinations from the last 30 UTC calendar days, with a `truncated` flag. These are view and outbound-click counts, not unique visitors or confirmed game claims. The explanatory verification page is not included in this counter.

Local preview startup applies both idempotent migrations and preserves the catalogue. Production uses the existing deploy migration command; an empty D1 initialized by cron includes both tables. While an existing deployment is awaiting the new migration, legacy totals keep working and private reporting returns `migration_required` for the new breakdowns. No public analytics endpoint or third-party tracking service is added.

## Auditing Epic coverage

Run `npm run audit:coverage` to compare GamerPower’s Epic PC game leads with the official Epic featured feed and the local `data/catalog.json` snapshot. It prints a JSON report and does not change the catalogue or running database. `--no-catalog` checks only the live featured feed; `--catalog FILE` compares a separately exported snapshot. Coverage means an offer is present in those checked sources, not that every store promotion has been found.

The audit checks at most 20 candidates by default (`--limit 1-50`), with three concurrent requests and 12-second request timeouts. Only allowlisted GamerPower redirects are inspected, without fetching their destinations. Uncovered games stay marked `needs-official-verification`; third-party deadlines are explicitly unverified and have no assumed timezone. Source failures and unresolved redirects remain visible in a partial report.

To save a report, use `npm run audit:coverage -- --output .sites-runtime/coverage/NEW-NAME.json`. The destination must be a new JSON file outside `data/` and `public/`; existing files are never overwritten. Exit codes are 0 for a complete audit, 1 for partial results or an operational error, and 2 for invalid arguments. This is an operator tool, not an additional publishing source or a scheduled notification.

## Reviewing Epic offers outside the featured feed

The local review workflow accepts evidence from an actual review of an official US Epic offer. It validates that evidence's format and eligibility assertions; it does not visit the store or prove that an operator's assertions are true. Third-party leads remain candidates until the official price, license, region and deadline have been checked. An English `en-US` page alone does not establish US pricing or availability.

A version 1 `verify` input contains `campaignId`, `title`, `storeUrl`, `sourceUrl`, `observedAt`, `end`, `reviewer`, `evidence` and `deadlineEvidence`. It also explicitly records `region: "US"`, `currency: "USD"`, integer-cent `originalPrice` greater than zero, `currentPrice: 0`, `baseGame: true`, `fullGame: true`, `platforms` containing `"windows"` and/or `"macos"`, `freeToKeep: true`, and false `couponRequired`, `subscriptionRequired` and `keyRequired`. Use a truthful reviewer/tool label and a short description of what the official evidence showed. The deadline evidence must include the source's timezone basis; do not convert a third-party date of unknown timezone into an official deadline. Optional metadata includes an official product namespace, an independently verified start, artwork, synopsis and a short original recommendation.

Observations must be in the past and less than 24 hours old. Exact dates require an explicit timezone, and a verified offer's deadline must still be in the future. If the publisher did not announce a start, the first actual observation is labelled “First verified.” Rechecking a continuing campaign preserves its ID and page URL. A new non-overlapping promotion uses a new campaign ID. A `withdraw` input identifies an existing campaign and records its actual observation time, official source, reviewer and reason; it never renews the earlier free-price evidence.

Preview the proposed local change first:

```sh
npm run review:epic -- --input /absolute/path/review.json
```

Apply the reviewed input to the local catalogue:

```sh
npm run review:epic -- --input /absolute/path/review.json --apply
```

The command shares the refresh script's catalogue lock, saves a write-once audit record under `data/editorial-reviews/`, then atomically updates `data/catalog.json`. It does not change the Steam candidate queue or pretend that all sources were just refreshed. Detailed review evidence stays in the audit file; the public offer keeps only its review association and necessary display fields. `--data-dir DIR` isolates the catalogue, audit files and lock for testing.

Replaying the saved audit preserves the original observation and audit identity. To apply that same review to an existing local preview database, pass its SQLite file explicitly:

```sh
npm run review:epic -- --audit data/editorial-reviews/REVIEW-UUID.json --apply --sync-local-db .sites-runtime/dev.sqlite
```

The database file and app schema must already exist. For a fresh preview with no stored row, the command initializes from the original file catalogue, preserves its source timestamps, and starts with an empty candidate queue; that first synchronization still requires fresh evidence. For an existing row, it reads the latest snapshot inside a transaction, merges this review, and preserves other offers, source checks, candidate queues and activity counts. It does not replace the database with the entire file catalogue. File publication and SQLite synchronization are separate transactions: a database error is reported as a partial result and can be retried using the saved audit. This command does not provision a database or contact Cloudflare D1. Building or deploying the bundle does not import reviews into an existing production D1.

A manually reviewed offer remains independent of the featured feed and its verification time never advances just because a cron runs. Claim eligibility expires after 24 hours without a new review. If an unambiguous current featured-feed promotion later covers the same product and campaign, automatic checks can take over while preserving the stable campaign ID, game URL and review association. Subsequent missing-feed and source-failure handling follows the normal automated rules.

## Hosted Sites verification

The owner-linked Sites task uses the current Site origin and its service credential from get_site, then runs the shipped scripts/site-ops.mjs helper through hidden standard input. The file contains no credentials. Obtain the source revision from the Site's source repository if the current checkout is unavailable. Send one JSON line with token, origin and action (refresh, status, or approve). Optional input for refresh is {"discoverAppIds":[123]}. Approve takes {"appid":123,"category":"keep"} or trial.

1. Trigger refresh. It checks the three stores and saves the results. If a publisher announced a new Steam activity, pass its numeric Steam app ID as a lead.
2. Read status after the refresh. Review each proposed event against its linked official US store page or publisher announcement, including the actual license, deadline and base-game requirement. For a straightforward Steam offer, use approve, which verifies the US storefront again. Publisher-specific entitlements without the requisite machine-readable store evidence need an editorial source update and should remain in review.
3. When approving a game, add an optional `recommendation` to the approve input (locally use `--recommendation TEXT`). In one or two English sentences, say who would enjoy it and why, using a concrete detail from Steam or the publisher. Check any special access steps against the current promotion. The field accepts up to 300 characters of plain text on one line. Reapproving without this field preserves the saved note.
4. Read back status and /api/catalog. A 409 means a concurrent update won. Read current status and retry. A 502 from refresh means at least one source failed. Check the per-store status for the last successful check. Daily aggregate counts are included in the authenticated status response.

Production ops require both access to the private Site and its scoped maintenance key. The owner stores the derived key as a Sites secret using the helper's setup-proof action when provisioning or deliberately rotating the Site service token. Keep secrets out of command lines, source control and logs. The public content routes, robots file and sitemap have no dependency on the maintenance credential. Google Search Console ownership verification is performed by the owner of the eventual public property.
