import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { refreshFetcher } from '../src/request-budget.mjs';

// Node accepts redirect:error without Workers' compatibility opt-in. Keep the
// deployed runtime contract alongside the network-policy test so Node-only
// refresh tests cannot silently approve an unusable Workers configuration.
// Cloudflare enables this behavior by default from 2026-12-22:
// https://developers.cloudflare.com/workers/configuration/compatibility-flags/#reject-redirects-in-fetch

test('Workers deployment enables the redirect rejection used by catalogue requests', async () => {
  const config = JSON.parse(readFileSync('wrangler.jsonc', 'utf8'));
  const flags = new Set(config.compatibility_flags || []);
  let mode;
  await refreshFetcher(async (_input, options) => {
    mode = options.redirect;
    return new Response('fixture');
  })('https://fixture.test/');
  assert.equal(mode, 'error');
  assert.match(config.compatibility_date, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(!flags.has('no_fetch_redirect_error'), 'The refresh policy must not be disabled in Workers');
  assert.ok(config.compatibility_date >= '2026-12-22' || flags.has('fetch_redirect_error'),
    'Before 2026-12-22 Workers requires fetch_redirect_error for every guarded source request');
});
