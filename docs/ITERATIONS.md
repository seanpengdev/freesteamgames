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

## Next iteration candidates

1. Find real activity coverage gaps without accepting third-party deadlines as proof.
2. Persist source failure diagnostics and expose authenticated freshness checks.
3. Guide visitors from expired game pages to currently verified giveaways; make page metadata reflect the actual offer state.
4. Explain verification and coverage, then improve individual game content using verifiable details.
5. Add meaningful page/store/game-level measurements before expanding topic pages.
