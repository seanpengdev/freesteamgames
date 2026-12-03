# Dropweek · Free Steam Game Giveaways

An English-language tracker for time-limited US Steam base-game offers. The homepage and archive render on the server. Dates with a confirmed time use UTC before JavaScript localizes them. The application stores aggregate daily page views, Steam clicks, and calendar downloads without visitor identifiers.

## Local preview

Use Node.js 24 or newer. Run `npm ci`, `npm run build`, and `npm run dev`. Open the printed localhost address. Rebuild and restart after editing the source. Run `npm test` for classification, calendar, refresh, and HTTP regression coverage. The local SQLite database lives in the ignored .sites-runtime directory and remains separate from hosted D1.

## Deploy on Cloudflare Workers

Connect this repository to the `freesteamgames` Worker with `main` as its production branch. Use the repository root for the build. Leave the dashboard build command empty, and set the **production deploy command** to `npm run deploy`. Wrangler runs `npm run build` through the build command in wrangler.jsonc, then uploads the ES module at `dist/server/index.js`. The module serves its own CSS, images and other assets.

The deploy script also applies pending SQL migrations from `drizzle/` to the `DB` binding. Wrangler provisions or reuses `freesteamgames-db` in your Cloudflare account. The build token needs permission to deploy Workers and edit D1. A Worker deployed with the dashboard default `npx wrangler deploy` can initialize empty D1 tables on its first scheduled check. Use `npm run deploy` in production so that future schema migrations are applied too. Preview builds should retain the dashboard's preview command.

The Cloudflare Worker has its own D1 catalogue. Its Cron Trigger runs at seven minutes past each hour UTC, independently of page visits. Each successful check publishes newly confirmed US Steam base-game giveaways and free weekends with a verified end time. Leads without matching store evidence remain eligible for editorial review. A failed check retains the last published snapshot and records a failed run in Cloudflare. The scheduled check uses its D1 binding and requires no maintenance key.

## Keeping offers accurate

The candidate feed is GamerPower’s Steam game API plus featured promotions on the US Steam store. Steam store evidence confirms eligibility and supplies the claim or trial deadline. Each offer also has an official source link. The publisher-only Friend Pass record retains its own verification date. Unknown cutoff hours are displayed as dates. A failed refresh retains the previous published catalogue and exposes the last successful verification time.

For local source curation run `node scripts/refresh.mjs`; add `--discover APPID` to inspect a publisher lead. Review data/candidates.json against the US Steam game and publisher page. Use `node scripts/refresh.mjs --approve APPID --category keep` (or `trial`) to recheck and add the eligible event to the local catalog. Use `--data-dir PATH` for an isolated snapshot. The deployed site's working catalogue and review queue are stored in D1, independently of this local file.

## Hosted Sites verification

The owner-linked Sites task uses the current Site origin and its service credential from get_site, then runs the shipped scripts/site-ops.mjs helper through hidden standard input. The file contains no credentials. Obtain the source revision from the Site's source repository if the current checkout is unavailable. Send one JSON line with token, origin and action (refresh, status, or approve). Optional input for refresh is {"discoverAppIds":[123]}. Approve takes {"appid":123,"category":"keep"} or trial.

1. Trigger refresh. It reads the two discovery feeds, checks tracked Steam offers and commits its result. If a publisher announced a new activity, pass its numeric Steam app ID as a lead.
2. Read status after the refresh. Review each proposed event against its linked official US store page or publisher announcement, including the actual license, deadline and base-game requirement. For a straightforward Steam offer, use approve, which verifies the US storefront again. Publisher-specific entitlements without the requisite machine-readable store evidence need an editorial source update and should remain in review.
3. When approving a game, add an optional `recommendation` to the approve input (locally use `--recommendation TEXT`). In one or two English sentences, say who would enjoy it and why, using a concrete detail from Steam or the publisher. Check any special access steps against the current promotion. The field accepts up to 300 characters of plain text on one line. Reapproving without this field preserves the saved note.
4. Read back status and /api/catalog. A 409 means a concurrent update won. Read current status and retry. A 502 from refresh means an upstream failed; the previous verified catalogue remains available. Retry transient failures once. Daily aggregate counts are included in the authenticated status response.

Production ops require both access to the private Site and its scoped maintenance key. The owner stores the derived key as a Sites secret using the helper's setup-proof action when provisioning or deliberately rotating the Site service token. Keep secrets out of command lines, source control and logs. The public content routes, robots file and sitemap have no dependency on the maintenance credential. Google Search Console ownership verification is performed by the owner of the eventual public property.
