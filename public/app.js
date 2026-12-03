(() => {
  const all = (selector, root = document) => [...root.querySelectorAll(selector)];
  const clock = new Intl.DateTimeFormat('en-US', {
    month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short'
  });
  for (const element of all('time[data-local]')) {
    const value = new Date(element.dateTime);
    if (Number.isFinite(value.getTime())) element.textContent = clock.format(value);
  }

  const offers = document.querySelector('[data-offers]');
  for (const button of all('[data-filter]')) {
    button.addEventListener('click', () => {
      for (const option of all('[data-filter]')) option.setAttribute('aria-pressed', String(option === button));
      for (const card of all('[data-category]', offers)) {
        card.hidden = button.dataset.filter !== 'all' && button.dataset.filter !== card.dataset.category;
      }
    });
  }

  const search = document.querySelector('[data-archive-search]');
  search?.addEventListener('input', () => {
    const query = search.value.trim().toLocaleLowerCase();
    const rows = all('[data-archive-row]');
    for (const item of rows) item.hidden = !item.dataset.title.toLocaleLowerCase().includes(query);
    document.querySelector('[data-no-results]').hidden = rows.some(item => !item.hidden);
  });

  function updateClocks() {
    for (const timer of all('[data-countdown]')) {
      const remaining = Date.parse(timer.dataset.countdown) - Date.now();
      const mins = Math.ceil(remaining / 60000);
      const hours = Math.floor(mins / 60);
      if (remaining <= 0) {
        timer.textContent = 'Ended';
        timer.closest('[data-category]')?.querySelectorAll('[data-steam], [download]').forEach(link => link.remove());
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
  tick();
  setInterval(tick, 15000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
  function record(action) {
    if (navigator.doNotTrack === '1' || navigator.globalPrivacyControl) return;
    if (navigator.sendBeacon) navigator.sendBeacon('/signals', action);
  }
  record(document.body.dataset.page === 'archive' ? 'archive_view' : 'tracker_view');
  document.addEventListener('click', event => {
    const action = event.target.closest?.('a[data-steam]')?.dataset.steam;
    if (action === 'claim' || action === 'play') record(action);
  });
})();
