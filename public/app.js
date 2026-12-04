(() => {
  const all = (selector, root = document) => [...root.querySelectorAll(selector)];
  function consumeAutomaticReload() {
    try {
      const state = history.state;
      if (!state || !Object.hasOwn(state, 'dropweekAutomaticReload')) return false;
      const marker = state.dropweekAutomaticReload;
      const next = {...state};
      delete next.dropweekAutomaticReload;
      history.replaceState(next, '');
      return marker?.path === location.pathname && marker.reload === true &&
        performance.getEntriesByType('navigation')[0]?.type === 'reload';
    } catch { return false; }
  }
  // Consume only a previous document's marker, before tick can request a new reload.
  const automaticReload = consumeAutomaticReload();
  function markAutomaticReload() {
    try {
      history.replaceState({...history.state, dropweekAutomaticReload: {
        path:location.pathname, reload:true
      }}, '');
    } catch { /* Analytics state must never prevent a necessary page refresh. */ }
  }
  const timeOptions = { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' };
  const clock = new Intl.DateTimeFormat('en-US', timeOptions);
  const historyClock = new Intl.DateTimeFormat('en-US', { ...timeOptions, year: 'numeric' });
  const fullClock = new Intl.DateTimeFormat('en-US', { ...timeOptions, year: 'numeric', timeZoneName: 'long' });
  const localTimes = all('time[data-local]').filter(element => Number.isFinite(Date.parse(element.dateTime)));
  for (const element of localTimes) {
    const value = new Date(element.dateTime);
    element.textContent = (element.hasAttribute('data-local-year') ? historyClock : clock).format(value);
    element.title = fullClock.format(value);
    element.setAttribute('aria-label', element.title);
  }
  const search = document.querySelector('[data-archive-search]');
  function saveArchiveSearch() {
    if (!search) return;
    try {
      history.replaceState({...history.state, dropweekArchiveSearch: {
        path:location.pathname + location.search, query:search.value
      }}, '');
    } catch { /* History state is optional; filtering still works without it. */ }
  }
  function archiveSearchText(value) {
    return value.normalize('NFKC').toLocaleLowerCase('en-US').replace(/&/g, ' and ')
      .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  }
  function filterArchive() {
    if (!search) return;
    const query = archiveSearchText(search.value);
    const rows = all('[data-archive-row]');
    for (const item of rows) item.hidden = !archiveSearchText(item.dataset.title).includes(query);
    const matches = rows.filter(item => !item.hidden).length;
    document.querySelector('[data-no-results]').hidden = matches > 0;
    document.querySelector('[data-archive-count]').textContent = matches;
    const status = document.querySelector('[data-archive-status]');
    const message = query ? (matches ? `${matches} ended ${matches === 1 ? 'offer matches' : 'offers match'} your search.`
      : 'No ended offers match your search.') : `${matches} ended ${matches === 1 ? 'offer' : 'offers'} shown.`;
    // Keep one complete announcement, and avoid repeating it while the count
    // is unchanged or a history-restoration pass reapplies the same filter.
    if (status && status.textContent !== message) status.textContent = message;
  }
  function restoreArchiveSearch() {
    try {
      const saved = history.state?.dropweekArchiveSearch;
      if (saved?.path === location.pathname + location.search && typeof saved.query === 'string') search.value = saved.query;
    } catch { /* Use any form value the browser has restored instead. */ }
    filterArchive();
  }
  if (search) {
    search.addEventListener('input', filterArchive);
    restoreArchiveSearch();
    window.addEventListener('pagehide', saveArchiveSearch);
    // History navigation can restore form values after pageshow without an
    // input event. Apply the final restored value in the next task.
    window.addEventListener('pageshow', () => setTimeout(restoreArchiveSearch, 0));
  }

  const feed = document.querySelector('[data-rss]');
  if (feed) {
    const address = feed.querySelector('[data-feed-url]');
    const copy = feed.querySelector('[data-copy-feed]');
    const feedback = feed.querySelector('[data-feed-status]');
    address.addEventListener('focus', () => address.select());
    if (navigator.clipboard?.writeText) {
      copy.hidden = false;
      copy.addEventListener('click', async () => {
        copy.disabled = true;
        feedback.textContent = '';
        try {
          await navigator.clipboard.writeText(address.value);
          feedback.textContent = 'Feed URL copied. Add it to your reader.';
        } catch {
          address.focus();
          address.select();
          feedback.textContent = 'Copy the selected address manually.';
        } finally { copy.disabled = false; }
      });
    }
    for (const link of all('[data-open-feed]')) link.addEventListener('click', event => {
      event.preventDefault();
      feed.open = true;
      feed.querySelector('summary').focus();
      feed.scrollIntoView({block:'nearest'});
    });
  }

  // Keep status time independent of the visitor's system clock. Navigation
  // timing includes time spent downloading/parsing this document and script.
  const serverTime = Date.parse(document.querySelector('meta[name="server-time"]')?.content);
  const wallAtStart = Date.now();
  const monotonicAtStart = performance.now();
  const responseStart = performance.getEntriesByType('navigation')[0]?.responseStart;
  const receivedAt = Number.isFinite(responseStart) && responseStart > 0 && responseStart <= monotonicAtStart
    ? responseStart : monotonicAtStart;
  function statusTime() {
    return Number.isFinite(serverTime) ? serverTime + Math.max(0, performance.now() - receivedAt) : Date.now();
  }

  function updateClocks(now) {
    for (const reveal of all('[data-reveal-expires]')) {
      if (now >= Date.parse(reveal.dataset.revealExpires)) removeReveal(reveal);
    }
    for (const summary of all('[data-review-expires]')) {
      if (now >= Date.parse(summary.dataset.reviewExpires)) summary.remove();
    }
    for (const timer of all('[data-countdown]')) {
      const remaining = Date.parse(timer.dataset.countdown) - now;
      if (!Number.isFinite(remaining)) continue;
      const mins = Math.ceil(remaining / 60000);
      const hours = Math.floor(mins / 60);
      if (remaining <= 0) {
        timer.textContent = 'Ended';
        const offer = timer.closest('[data-category]');
        offer?.querySelectorAll('[data-offer-action], [data-steam], [download], [data-access-instructions]').forEach(element => element.remove());
        for (const guide of all('[data-claim-guide]')) {
          if (guide.dataset.claimGuide === offer?.dataset.eventId) guide.remove();
        }
      } else {
        timer.textContent = hours >= 24 ? Math.floor(hours / 24) + 'd ' + (hours % 24) + 'h left'
          : hours ? hours + 'h ' + (mins % 60) + 'm left' : mins + 'm left';
      }
    }
    const guides = document.querySelector('[data-claim-guides]');
    if (guides && !guides.querySelector('[data-claim-guide]')) guides.hidden = true;
  }

  function removeReveal(reveal) {
    const section = reveal.closest('.offer-section');
    reveal.remove();
    if (section && !section.querySelector('li')) section.remove();
  }

  // Reload server-side classifications when the displayed list crosses a state boundary.
  const boundary = Date.parse(document.querySelector('meta[name="next-change"]')?.content);
  let refreshing = false;
  function tick() {
    const now = statusTime();
    updateClocks(now);
    // Some browsers pause their monotonic clock during device sleep. A wall
    // clock correction or a wake-up needs a fresh server response, not a guess.
    const clockChanged = Number.isFinite(serverTime) &&
      Math.abs((Date.now() - wallAtStart) - (performance.now() - monotonicAtStart)) > 5000;
    if ((clockChanged || (Number.isFinite(boundary) && now >= boundary)) && !refreshing) {
      refreshing = true;
      // The old classifications cannot authorize a claim while reloading.
      all('[data-offer-action], [data-steam], [download], [data-claim-guide], [data-access-instructions]').forEach(element => element.remove());
      // A paused monotonic clock cannot establish whether the ratings are fresh.
      if (clockChanged) all('[data-review-expires]').forEach(element => element.remove());
      if (clockChanged) all('[data-reveal-expires]').forEach(removeReveal);
      const guides = document.querySelector('[data-claim-guides]');
      if (guides) guides.hidden = true;
      if (page === 'archive') all('[data-live-status]').forEach(element => element.remove());
      saveArchiveSearch();
      markAutomaticReload();
      location.reload();
    }
  }
  const page = document.body.dataset.page;
  if (page === 'tracker' || page === 'game' || page === 'archive') {
    tick();
    setInterval(() => { if (!document.hidden) tick(); }, 15000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
    window.addEventListener('pageshow', event => { if (event.persisted) tick(); });
  }
  function record(action, offerId) {
    if (navigator.doNotTrack === '1' || navigator.globalPrivacyControl) return;
    const signal = {action, path:location.pathname};
    if (offerId) signal.offerId = offerId;
    if (navigator.sendBeacon) navigator.sendBeacon('/signals', JSON.stringify(signal));
  }
  if (!automaticReload && (page === 'tracker' || page === 'archive' || page === 'game')) record(page + '_view');
  function activateOffer(event) {
    const link = event.target.closest?.('a[data-offer-action], a[data-steam]');
    if (!link) return;
    // A deadline can pass between interval ticks. Check again before the
    // browser follows this link, including keyboard and middle-button clicks.
    tick();
    if (refreshing || !link.isConnected) {
      event.preventDefault();
      return;
    }
    if (event.type !== 'click') return;
    const action = link.dataset.offerAction || link.dataset.steam;
    const offerId = link.closest('[data-event-id]')?.dataset.eventId;
    if ((action === 'claim' || action === 'play') && offerId) record(action, offerId);
  }
  document.addEventListener('click', activateOffer);
  document.addEventListener('auxclick', activateOffer);
})();
