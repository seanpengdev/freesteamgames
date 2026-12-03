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

## Next iteration candidates

1. Find real activity coverage gaps without accepting third-party deadlines as proof.
2. Persist source failure diagnostics and expose authenticated freshness checks.
3. Guide visitors from expired game pages to currently verified giveaways; make page metadata reflect the actual offer state.
4. Explain verification and coverage, then improve individual game content using verifiable details.
5. Add meaningful page/store/game-level measurements before expanding topic pages.
