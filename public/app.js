(() => {
  const all = (selector, root = document) => [...root.querySelectorAll(selector)];
  const clock = new Intl.DateTimeFormat('en-US', {
    month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short'
  });
  for (const element of all('time[data-local]')) {
    const value = new Date(element.dateTime);
    if (Number.isFinite(value.getTime())) element.textContent = clock.format(value);
  }

  const search = document.querySelector('[data-archive-search]');
  search?.addEventListener('input', () => {
    const query = search.value.trim().toLocaleLowerCase();
    const rows = all('[data-archive-row]');
    for (const item of rows) item.hidden = !item.dataset.title.toLocaleLowerCase().includes(query);
    const matches = rows.filter(item => !item.hidden).length;
    document.querySelector('[data-no-results]').hidden = matches > 0;
    document.querySelector('[data-archive-count]').textContent = matches;
  });

  function updateClocks() {
    for (const timer of all('[data-countdown]')) {
      const remaining = Date.parse(timer.dataset.countdown) - Date.now();
      if (!Number.isFinite(remaining)) continue;
      const mins = Math.ceil(remaining / 60000);
      const hours = Math.floor(mins / 60);
      if (remaining <= 0) {
        timer.textContent = 'Ended';
        timer.closest('[data-category]')?.querySelectorAll('[data-offer-action], [data-steam], [download]').forEach(link => link.remove());
      } else {
        timer.textContent = hours >= 24 ? Math.floor(hours / 24) + 'd ' + (hours % 24) + 'h left'
          : hours ? hours + 'h ' + (mins % 60) + 'm left' : mins + 'm left';
      }
    }
  }

  // Reload server-side classifications when the displayed list crosses a state boundary.
  const boundary = document.querySelector('meta[name="next-change"]')?.content;
  let refreshing = false;
  function tick() {
    updateClocks();
    if (boundary && Date.now() >= Date.parse(boundary) && !refreshing) {
      refreshing = true;
      location.reload();
    }
  }
  const page = document.body.dataset.page;
  if (page === 'tracker' || page === 'game') {
    tick();
    setInterval(() => { if (!document.hidden) tick(); }, 15000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
  }
  function record(action) {
    if (navigator.doNotTrack === '1' || navigator.globalPrivacyControl) return;
    if (navigator.sendBeacon) navigator.sendBeacon('/signals', action);
  }
  if (page === 'tracker' || page === 'archive' || page === 'game') record(page + '_view');
  document.addEventListener('click', event => {
    const link = event.target.closest?.('a[data-offer-action], a[data-steam]');
    const action = link?.dataset.offerAction || link?.dataset.steam;
    if (action === 'claim' || action === 'play') record(action);
  });
})();
