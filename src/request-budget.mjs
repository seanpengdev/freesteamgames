// Leave room for database operations within a Free Worker invocation's quota.
// All store, review and discovery requests in one refresh share this counter.
export function refreshFetcher(fetcher = fetch, limit = 45) {
  if (!Number.isSafeInteger(limit) || limit < 1) throw new TypeError('A positive request limit is required');
  let requests = 0;
  return async (input, options = {}) => {
    if (requests >= limit) throw new Error('Refresh request budget reached; remaining checks deferred');
    requests++;
    // Automatic redirect chains also consume subrequests. Only explicit,
    // allowlisted HEAD inspections may read a redirect without following it.
    return fetcher(input, { ...options, redirect: options.redirect === 'manual' ? 'manual' : 'error' });
  };
}
