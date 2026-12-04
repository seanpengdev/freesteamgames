import { statusOf } from './events.mjs';

const store = 'https://store.steampowered.com';
const giveawayFeed = 'https://www.gamerpower.com/api/giveaways?platform=steam&type=game';
const steamFeatured = store + '/api/featuredcategories/?cc=US&l=english';
const day = 86_400_000;
const discoveryLimit = 6;
const supportedPlayModes = new Set(['Online Co-op', 'Shared/Split Screen Co-op', 'Single-player']);
const factPlayModes = new Map([
  ['Single-player', 'single-player'], ['Co-op', 'co-op'], ['Shared/Split Screen PvP', 'local-multiplayer'],
  ['Online PvP', 'online-multiplayer'], ['Online Co-op', 'online-co-op'], ['Shared/Split Screen Co-op', 'local-co-op']
]);

function appNumber(value) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 && id <= 4294967295 ? id : null;
}

function httpURL(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}

function appFromURL(value) {
  const url = httpURL(value);
  if (url?.hostname !== 'store.steampowered.com') return null;
  return appNumber(url.pathname.match(/^\/app\/(\d+)(?:\/|$)/)?.[1]);
}

function instant(value) {
  const seconds = Number(value);
  return Number.isInteger(seconds) && seconds >= 946684800 && seconds < 4102444800
    ? new Date(seconds * 1000).toISOString() : null;
}

function unescapeHTML(value) {
  return value.replace(/&(quot|apos|amp|lt|gt|#39|#34);/g,
    (_, name) => ({ quot: '"', apos: "'", amp: '&', lt: '<', gt: '>', '#39': "'", '#34': '"' })[name]);
}

async function request(url, fetcher, headers) {
  // Exact public URLs only: a redirect may lead to an age or regional access gate.
  const response = await fetcher(url, { headers, redirect: 'error', signal: AbortSignal.timeout(12_000) });
  if (!response.ok) throw new Error(`${new URL(url).hostname} returned HTTP ${response.status}`);
  return response;
}

function flag(value) {
  return value === true || value === 1 ? true : value === false || value === 0 ? false : null;
}

function object(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function sourceInteger(value) {
  if (typeof value !== 'number' && (typeof value !== 'string' || !/^\d+$/.test(value))) return null;
  const number = Number(value);
  return Number.isSafeInteger(number) && number >= 0 ? number : null;
}

function steamRecord(html, appid) {
  const tag = html.match(/<div\b[^>]*\bdata-featuretarget="apppage-store-browse-cache"[^>]*>/i)?.[0];
  const raw = tag?.match(/\bdata-props="([^"]*)"/i)?.[1];
  if (!raw) throw new Error(`Steam store evidence unavailable for app ${appid}`);
  const payload = JSON.parse(unescapeHTML(raw));
  const items = (payload.rgPayloads || []).flatMap(group => group.rgStoreItems || []);
  const game = items.find(item => sourceInteger(item?.appid) === appid && sourceInteger(item?.id) === appid && item.item_type === 0);
  if (!game || flag(game.success) !== true) throw new Error(`Steam returned no matching store item for app ${appid}`);
  return game;
}

function offerTimes(item, now) {
  const offers = [];
  const weekend = item.free_weekend;
  const start = instant(weekend?.start_time);
  const end = instant(weekend?.end_time);
  if (weekend != null) {
    const relatedApp = weekend.appid == null || weekend.appid === 0 ? Number(item.appid) : sourceInteger(weekend.appid);
    if (!object(weekend) || relatedApp !== Number(item.appid) || !start || !end || Date.parse(start) >= Date.parse(end)) {
      throw new Error(`Steam trial evidence incomplete or mismatched for app ${item.appid}`);
    }
    if (Date.parse(start) <= now.getTime() && Date.parse(end) > now.getTime()) offers.push({ category: 'trial', start, end });
  }

  if (item.purchase_options != null && (!Array.isArray(item.purchase_options) || item.purchase_options.some(option => !object(option)))) {
    throw new Error(`Steam purchase options unavailable for app ${item.appid}`);
  }
  const options = [item.best_purchase_option, ...(item.purchase_options || []), item.self_purchase_option];
  for (const option of options) {
    if (option == null) continue;
    if (!object(option)) throw new Error(`Steam purchase option unavailable for app ${item.appid}`);
    const keep = option.is_free_to_keep;
    if (keep != null && ![false, true, 0, 1, '0', '1'].includes(keep)) {
      throw new Error(`Steam free-license evidence unavailable for app ${item.appid}`);
    }
    if (Number(keep) !== 1) continue;
    const conditions = [option.is_commercial_license, option.must_purchase_as_set].map(value => value == null ? false : flag(value));
    const dependencies = [option.bundleid, option.free_with_master_sub_appid].map(value => value == null ? 0 : sourceInteger(value));
    const count = option.included_game_count == null ? 1 : sourceInteger(option.included_game_count);
    if (conditions.includes(true) || dependencies.some(value => value > 0) || object(option.recurrence_info) ||
        (count !== null && count !== 1)) continue;
    if (conditions.includes(null) || dependencies.includes(null) || count === null || option.recurrence_info != null) {
      throw new Error(`Steam free-license conditions unavailable for app ${item.appid}`);
    }
    const price = sourceInteger(option.final_price_in_cents);
    if (price === null) throw new Error(`Steam free-license price unavailable for app ${item.appid}`);
    if (price > 0) continue;
    // An ordinary sale can end after the free license expires. Only this promotion field is used.
    const claimEnd = instant(option.free_to_keep_ends);
    if (!claimEnd) throw new Error(`Steam free-license deadline unavailable for app ${item.appid}`);
    if (Date.parse(claimEnd) > now.getTime()) {
      offers.push({ category: 'keep', start: now.toISOString(), startEvidence: 'first-verified', end: claimEnd });
      break;
    }
  }
  return offers;
}

function storeURL(appid) {
  return store + '/app/' + appid + '/?cc=US&l=english';
}

function safeImage(url, appid) {
  const host = httpURL(url)?.hostname;
  return host && (host.endsWith('.steamstatic.com') || host.endsWith('.steamusercontent.com'))
    ? url : 'https://cdn.akamai.steamstatic.com/steam/apps/' + appid + '/header.jpg';
}

function screenshotFor(details, appid) {
  if (!Array.isArray(details.screenshots)) return '';
  const hosts = /^(?:(?:shared|cdn)(?:\.(?:fastly|akamai|cloudflare))?\.steamstatic\.com|(?:images|shared)(?:\.(?:fastly|akamai|cloudflare))?\.steamusercontent\.com)$/;
  for (const shot of details.screenshots) {
    const value = shot?.path_full;
    if (typeof value !== 'string' || value.length > 1200 || value.trim() !== value || /[\p{Cc}\p{Cf}\\]/u.test(value)) continue;
    const url = httpURL(value);
    if (!url || url.username || url.password || url.port || !hosts.test(url.hostname)) continue;
    const product = url.pathname.match(/^\/(?:store_item_assets\/)?steam\/apps\/(\d+)\//)?.[1];
    if (product === String(appid) && /\.(?:jpe?g|png|webp)$/i.test(url.pathname)) return url.href;
  }
  return '';
}

function factsFrom(details, sourceUrl, observedAt) {
  const platforms = [['windows', 'windows'], ['mac', 'macos'], ['linux', 'linux']]
    .filter(([key]) => details.platforms?.[key] === true).map(([, platform]) => platform);
  const labels = Array.isArray(details.categories) ? details.categories.map(category => category?.description) : [];
  // Generic multiplayer and Remote Play support do not establish online play.
  const playModes = [...factPlayModes].filter(([label]) => labels.includes(label)).map(([, mode]) => mode);
  const thirdPartyAccount = typeof details.ext_user_account_notice === 'string' ? requirementText(details.ext_user_account_notice) : null;
  return platforms.length || playModes.length || thirdPartyAccount ? { platforms, playModes,
    ...(thirdPartyAccount ? { thirdPartyAccount } : {}), sourceUrl, observedAt } : null;
}

function requirementText(value) {
  // Only line breaks are understood inside a value. Do not flatten arbitrary
  // markup, which could combine qualifiers, links or a second requirement.
  const entities = { amp: '&', quot: '"', apos: "'", nbsp: ' ', lt: '<', gt: '>' };
  const text = value.replace(/<br\s*\/?>/gi, ' ').replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (entity, name) => {
    if (name[0] !== '#') return entities[name.toLowerCase()] ?? entity;
    const number = name[1].toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1));
    return number > 0 && number <= 0x10ffff && !(number >= 0xd800 && number <= 0xdfff)
      ? String.fromCodePoint(number) : entity;
  }).trim();
  if (!text || /[<>\p{Cc}\p{Cf}\p{Zl}\p{Zp}]|&(?:#[^;\s]*|[a-z]+);/iu.test(text)) return null;
  const plain = text.replace(/\s+/gu, ' ');
  return plain.length <= 160 ? plain : null;
}

function minimumRequirements(html) {
  if (typeof html !== 'string' || html.length > 32_000) return {};
  // The API's minimum property is the scope. Accept the observed Steam list
  // structure, with or without its heading; other layouts need separate review.
  const block = html.match(/^\s*(?:<strong>\s*Minimum:\s*<\/strong>\s*(?:<br\s*\/?>\s*)*)?<ul(?:\s+class=(?:"bb_ul"|'bb_ul'))?\s*>([\s\S]*?)<\/ul>\s*$/i);
  if (!block) return {};
  const rowPattern = /<li>\s*([\s\S]*?)\s*<\/li>/gi;
  const rows = [...block[1].matchAll(rowPattern)];
  if (!rows.length || block[1].replace(rowPattern, '').trim()) return {};
  const fields = new Map();
  for (const [, row] of rows) {
    const labels = [...row.matchAll(/\b(Memory|Storage|Network)\s*:/gi)].map(match => match[1].toLowerCase());
    if (!labels.length) continue;
    const label = row.match(/^(?:<strong>\s*(Memory|Storage|Network)\s*:\s*<\/strong>|(Memory|Storage|Network)\s*:)\s*([\s\S]*)$/i);
    for (const field of labels) {
      const valid = labels.length === 1 && label && !fields.has(field);
      fields.set(field, valid ? requirementText(label[3]) : null);
    }
  }
  return Object.fromEntries([...fields].filter(([, value]) => value !== null));
}

function requirementsFrom(details, sourceUrl, observedAt) {
  const minimum = [['windows', 'windows', 'pc_requirements'], ['mac', 'macos', 'mac_requirements'], ['linux', 'linux', 'linux_requirements']]
    .filter(([key]) => details.platforms?.[key] === true)
    .map(([, platform, key]) => ({ platform, ...minimumRequirements(details[key]?.minimum) }))
    .filter(entry => entry.memory || entry.storage || entry.network);
  return minimum.length ? { minimum, sourceUrl, observedAt } : null;
}

async function inspect(appid, now, fetcher) {
  const url = storeURL(appid);
  const page = await request(url, fetcher, { 'Accept-Language': 'en-US,en;q=0.9' });
  const item = steamRecord(await page.text(), appid);
  const visible = flag(item.visible);
  const restrictions = [item.unvailable_for_country_restriction, item.unavailable_for_country_restriction];
  if (visible === false || restrictions.some(value => flag(value) === true)) {
    return { title: item.name, proposals: [] };
  }
  if (visible !== true || restrictions.some(value => value != null && flag(value) === null)) {
    throw new Error(`Steam visibility evidence unavailable for app ${appid}`);
  }
  const windows = offerTimes(item, now);
  if (!windows.length) return { title: item.name, proposals: [] };
  const meta = await (await request(store + '/api/appdetails?appids=' + appid + '&cc=US&l=english', fetcher)).json();
  const details = meta?.[appid]?.data;
  if (flag(meta?.[appid]?.success) !== true || !object(details) || details.steam_appid !== appid ||
      typeof details.type !== 'string' || !details.type.trim() || details.type !== details.type.trim()) {
    throw new Error(`Steam app metadata incomplete or mismatched for app ${appid}`);
  }
  if (details.type !== 'game') return { title:item.name, proposals:[] };
  if (details.fullgame != null) {
    if (!object(details.fullgame) || !(sourceInteger(details.fullgame.appid) > 0)) {
      throw new Error(`Steam parent-game metadata unavailable for app ${appid}`);
    }
    return { title:item.name, proposals:[] };
  }
  if (typeof details.name !== 'string' || !details.name.trim() || typeof details.is_free !== 'boolean') {
    throw new Error(`Steam base-game metadata unavailable for app ${appid}`);
  }
  if (details.is_free && !windows.some(window => window.category === 'keep')) return { title:item.name, proposals:[] };
  const hero = screenshotFor(details, appid);
  const proposals = windows.map(window => ({
    id: `steam-${appid}-${window.category}-${window.start.slice(0, 10)}`,
    appid, title: details.name, ...window, region: 'US',
    genre: details.genres?.[0]?.description || 'PC game',
    summary: unescapeHTML(String(details.short_description || '').replace(/<[^>]*>/g, '').trim()),
    verifiedAt: now.toISOString(), sourceUrl: url, storeUrl: url,
    facts: factsFrom(details, url, now.toISOString()),
    requirements: requirementsFrom(details, url, now.toISOString()),
    image: safeImage(details.header_image, appid), ...(hero ? {hero} : {})
  }));
  if (Array.isArray(details.categories)) {
    const labels = details.categories.map(category => category?.description);
    const modes = [...new Set(labels.filter(label => supportedPlayModes.has(label)))];
    for (const proposal of proposals) proposal.categories = modes;
  }
  return { title: details.name, proposals };
}

function nearestWindow(catalog, proposal, now) {
  return catalog.events.find(event => {
    // A store package cannot renew publisher-specific access or inherit its
    // instructions. Match official store campaigns independently of those records.
    if (event.verificationMethod === 'publisher') return false;
    if (Number(event.appid) !== proposal.appid || event.category !== proposal.category) return false;
    if (event.end && Date.parse(event.end) === Date.parse(proposal.end)) return true;
    if (proposal.category === 'trial') {
      const sameStart = typeof event.start === 'string' && /^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/i.test(event.start) &&
        Date.parse(event.start) === Date.parse(proposal.start);
      // A closed trial needs the same precise start to establish an extension.
      // A later trial on the same calendar day must keep its own history.
      return sameStart || (statusOf(event, now) !== 'ended' && event.start?.slice(0, 10) === proposal.start.slice(0, 10));
    }
    return (event.end && Date.parse(event.end) > now.getTime()) ||
      (!event.end && event.endDate && event.endDate >= now.toISOString().slice(0, 10));
  });
}

function uniqueOffer(catalog, proposal) {
  const ids = new Set(catalog.events.map(event => event.id));
  let id = proposal.id;
  let suffix = 1;
  while (ids.has(id)) id = proposal.id + '-store-' + suffix++;
  return id === proposal.id ? proposal : { ...proposal, id };
}

function updateVerified(event, offer) {
  const updated = { ...event, end: offer.end, verifiedAt: offer.verifiedAt };
  // Explicit artwork choices, including an empty hero override, stay editorial.
  if (!Object.hasOwn(event, 'hero') && offer.hero) updated.hero = offer.hero;
  if (offer.category === 'trial') updated.start = offer.start;
  if (offer.categories) updated.categories = offer.categories;
  // A successful metadata read can explicitly clear unavailable descriptive data. A failed
  // request never reaches this update, so its previous evidence remains dated.
  if (offer.facts !== undefined) updated.facts = offer.facts;
  if (offer.requirements !== undefined) updated.requirements = offer.requirements;
  delete updated.endDate;
  delete updated.unconfirmedAt;
  return updated;
}

export async function approveSteamOffer({ catalog, appid, category, recommendation, now = new Date(), fetcher = fetch }) {
  now = new Date(now);
  appid = appNumber(appid);
  if (!appid || !['keep', 'trial'].includes(category)) throw new Error('Choose a valid Steam app ID and keep or trial.');
  if (recommendation !== undefined) {
    const note = typeof recommendation === 'string' ? recommendation.trim() : '';
    if (!note || [...note].length > 300 || /[\p{Cc}\p{Zl}\p{Zp}]|<\/?[a-z!][^>]*>/iu.test(note)) {
      throw new Error('A recommendation must be plain text on one line, from 1 to 300 characters.');
    }
    recommendation = note;
  }
  const {proposals} = await inspect(appid, now, fetcher);
  const proposal = proposals.find(offer => offer.category === category);
  if (!proposal) throw new Error('No matching active, time-limited base-game offer on the US Steam store.');
  const old = nearestWindow(catalog, proposal, now);
  const event = old ? updateVerified(old, proposal) : uniqueOffer(catalog, proposal);
  if (recommendation !== undefined) event.recommendation = recommendation;
  const events = old ? catalog.events.map(entry => entry.id === old.id ? event : entry) : [...catalog.events, event];
  // Approving a single offer does not advance the catalogue-wide discovery check.
  return { catalog: { ...catalog, events }, event };
}

function giveawayLead(entry) {
  if (entry.type?.toLowerCase() !== 'game' || !/\bsteam\b/i.test(entry.platforms || '')) return null;
  const text = [entry.title, entry.description, entry.instructions].filter(Boolean).join(' ');
  if (/\b(?:steam\s*[- ]?keys?|activate a product on steam|steam\s*(?:code|keys?)\s*(?:giveaway|redemption)|demo|playtest|dlc|in-game loot)\b/i.test(text)) return null;
  const url = httpURL(entry.gamerpower_url);
  if (!url || !['www.gamerpower.com','gamerpower.com'].includes(url.hostname)) return null;
  const sources = [entry.open_giveaway_url, ...(text.match(/https:\/\/store\.steampowered\.com\/app\/\d+/gi) || [])];
  const appid = sources.map(appFromURL).find(Boolean) || null;
  const openURL = giveawayRedirect(entry.open_giveaway_url);
  return { key: 'gp-' + entry.id, appid, title: String(entry.title), url: url.href,
    ...(openURL && !appid ? { openURL } : {}),
    reason: 'Publisher or US Steam confirmation required.' };
}

function giveawayRedirect(value) {
  const url = httpURL(value);
  if (!url || !['https://www.gamerpower.com', 'https://gamerpower.com'].includes(url.origin) ||
      url.username || url.password || !/^\/open\/[a-z\d-]+\/?$/i.test(url.pathname)) return null;
  return url.origin + url.pathname;
}

async function redirectedAppID(value, fetcher) {
  const url = giveawayRedirect(value);
  if (!url) return null;
  // Inspect GamerPower's redirect without fetching a retailer or key-redemption website.
  const response = await fetcher(url, { method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(12_000) });
  if (response.status >= 500 || response.status === 429) throw new Error(`GamerPower returned HTTP ${response.status}`);
  if (response.status < 300 || response.status >= 400) return null;
  return appFromURL(response.headers.get('Location'));
}

async function readGiveaways(fetcher) {
  const response = await request(giveawayFeed, fetcher);
  // GamerPower documents HTTP 201 for an empty Steam giveaway feed.
  if (response.status === 201) return [];
  const rows = await response.json();
  if (!Array.isArray(rows)) throw new Error('Unrecognized GamerPower feed');
  return rows.map(giveawayLead).filter(Boolean);
}

async function readSpotlights(fetcher) {
  const feed = await (await request(steamFeatured, fetcher)).json();
  if (!Array.isArray(feed.specials?.items)) throw new Error('Unrecognized Steam featured feed');
  const leads = new Map();
  for (const group of Object.values(feed)) {
    for (const item of group?.items || []) {
      if (!/free (?:week|play|to keep)/i.test([item.name, item.body].join(' ')) && item.discount_percent !== 100) continue;
      const appid = appFromURL(item.url) || (item.type === 0 ? appNumber(item.id) : null);
      if (appid) leads.set(appid, { key: 'steam-' + appid, appid, title: item.name, url: storeURL(appid),
        reason: 'Steam featured promotion requires base-game review.' });
    }
  }
  return [...leads.values()];
}

function requiresCheck(event, now) {
  // Publisher-specific access (for example, a time-limited Friend Pass) has its own
  // dated official evidence; a regular store package cannot reconfirm that license.
  if (event.verificationMethod === 'publisher') return false;
  if (event.start && Date.parse(event.start) > now.getTime()) return false;
  if (event.end) return Date.parse(event.end) > now.getTime();
  if (event.endDate) return event.endDate >= now.toISOString().slice(0, 10);
  return now.getTime() - Date.parse(event.verifiedAt) < 14 * day;
}

export async function refreshCatalog({ catalog, candidates = [], now = new Date(), fetcher = fetch,
  discoverAppIds = [], publishVerified = false, rotateTracked = false }) {
  now = new Date(now);
  const timestamp = now.toISOString();
  const errors = [];
  const upstream = await Promise.allSettled([readGiveaways(fetcher), readSpotlights(fetcher)]);
  const leads = [];
  for (const result of upstream) {
    if (result.status === 'fulfilled') leads.push(...result.value);
    else errors.push(result.reason.message);
  }
  for (const value of discoverAppIds) {
    const appid = appNumber(value);
    if (appid) leads.push({ key: 'steam-' + appid, appid, title: 'Steam app ' + appid, url: storeURL(appid),
      reason: 'Publisher lead requires US Steam confirmation.' });
  }

  const queue = new Map(candidates.filter(entry => !entry.lastSeen || Date.parse(entry.lastSeen) >= now.getTime() - 14 * day)
    .map(entry => [entry.key, { ...entry }]));
  for (const lead of leads) {
    const previous = queue.get(lead.key);
    queue.set(lead.key, { ...previous, ...lead, appid: lead.appid || previous?.appid || null,
      firstSeen: previous?.firstSeen || timestamp, lastSeen: timestamp });
  }
  const events = [...catalog.events];
  const tracked = events.filter(event => requiresCheck(event, now));
  const activeIDs = [...new Set(tracked.map(event => appNumber(event.appid)).filter(Boolean))];
  const queueTime = entry => {
    // A never-checked lead joins at its actual arrival time, not at the head of
    // every older retry. Rejected feed entries can then be removed normally:
    // reappearing next pass cannot continually preempt a failed request.
    for (const value of [entry.lastChecked, entry.firstSeen]) {
      const time = Date.parse(value);
      if (Number.isFinite(time) && time <= now.getTime()) return time;
    }
    return 0;
  };
  const pending = [...queue.values()].filter(entry => (entry.appid || entry.openURL) && !activeIDs.includes(appNumber(entry.appid)))
    .sort((a, b) => queueTime(a) - queueTime(b));
  // Budget distinct game inspections, not the number of feeds mentioning them.
  // Unknown redirects have their own equally bounded lookup budget.
  const appids = new Set(activeIDs);
  const discovered = new Set();
  let redirects = 0;
  for (const entry of pending) {
    if (discovered.size >= discoveryLimit) break;
    let appid = appNumber(entry.appid);
    if (!appid && redirects >= discoveryLimit) continue;
    try {
      entry.lastChecked = timestamp;
      if (!appid) {
        redirects++;
        appid = await redirectedAppID(entry.openURL, fetcher);
      }
      if (!appid) continue;
      entry.appid = appid;
      if (appids.has(appid)) continue;
      // All known aliases share the attempt, including when the official
      // request fails; stale duplicate keys must not restart its queue age.
      for (const alias of queue.values()) if (appNumber(alias.appid) === appid) alias.lastChecked = timestamp;
      appids.add(appid);
      discovered.add(appid);
    } catch (error) {
      errors.push(error.message);
    }
  }
  const newOffers = [];
  // A constrained scheduled tick can verify only a prefix. Give new discoveries
  // a chance to open now and move the starting point for existing apps each tick.
  const offset = rotateTracked && activeIDs.length ? Math.floor(now.getTime() / (15 * 60_000)) % activeIDs.length : 0;
  const inspectionOrder = rotateTracked ? [...discovered, ...activeIDs.slice(offset), ...activeIDs.slice(0, offset)] : appids;
  for (const appid of inspectionOrder) {
    try {
      const { proposals, title } = await inspect(appid, now, fetcher);
      for (const current of catalog.events.filter(event => Number(event.appid) === appid)) {
        const index = events.findIndex(event => event.id === current.id);
        const offer = proposals.find(entry => entry.category === current.category && nearestWindow(catalog, entry, now)?.id === current.id);
        // Discovery may recheck an app after its recorded deadline. Preserve a
        // verified extension even though that old record was not due for polling.
        if (!offer && !tracked.includes(current)) continue;
        events[index] = offer ? updateVerified(current, offer) :
          { ...current, unconfirmedAt: current.unconfirmedAt || timestamp };
      }
      const pendingOffers = proposals.filter(entry => !nearestWindow(catalog, entry, now)).map(entry => uniqueOffer(catalog,entry));
      newOffers.push(...pendingOffers);
      const entries = [...queue.values()].filter(entry => Number(entry.appid) === appid);
      if (pendingOffers.length && !entries.length) {
        entries.push({ key: 'steam-' + appid, appid, title, url: storeURL(appid), firstSeen: timestamp, lastSeen: timestamp });
      }
      for (const entry of entries) {
        if (!pendingOffers.length) {
          queue.delete(entry.key);
          continue;
        }
        queue.set(entry.key, { ...entry, title, lastChecked: timestamp, reason: 'US Steam offer verified; awaiting editorial approval.',
          proposal: pendingOffers[0] });
      }
    } catch (error) {
      errors.push(`App ${appid}: ${error.message}`);
    }
  }
  const ok = errors.length === 0;
  // Every new offer reached here only after its own complete official inspection.
  // A failed feed or different app does not invalidate that independent evidence.
  if (publishVerified) {
    events.push(...newOffers);
    const publishedApps = new Set(newOffers.map(offer => offer.appid));
    for (const entry of queue.values()) {
      if (publishedApps.has(entry.appid)) queue.delete(entry.key);
    }
  }
  // A failed discovery feed or unrelated app must not erase a successful official
  // recheck. Failed app checks leave their own records untouched; only a complete
  // pass advances the store timestamp. New offers use their own successful checks.
  const updated = ok || events.some((event, index) => event !== catalog.events[index]);
  return { catalog: updated ? { ...catalog, events, checkedAt: ok ? timestamp : catalog.checkedAt } : catalog,
    candidates: [...queue.values()], ok, errors };
}
