import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const script = readFileSync('public/app.js', 'utf8');
const stamp = Date.parse('2026-12-04T12:00:00Z');
const hour = 3_600_000;
const iso = value => new Date(value).toISOString();

function browser({skew = 0, serverTime = iso(stamp), boundary = iso(stamp + hour),
  deadline = stamp + hour, monotonicStart = 1000, responseStart = 1000, page = 'game', otherUpcoming = false,
  doNotTrack = '1', globalPrivacyControl = false, pathname = '/game/example/', navigationType = 'navigate',
  historyEntry = {state:null}, historyError} = {}) {
  let wall = stamp + skew, monotonic = monotonicStart, reloads = 0, interval;
  const listeners = {}, windowListeners = {}, beacons = [];
  const removable = extra => ({removed:false, get isConnected() {return !this.removed;}, remove() {this.removed = true;}, ...extra});
  const claim = removable({}), instructions = removable({});
  const accessNote = removable({}), otherAccessNote = removable({});
  const liveStatus = removable({});
  const guide = removable({dataset:{claimGuide:'offer'}});
  const review = removable({dataset:{reviewExpires:iso(stamp+60_000)}});
  const reveal = removable({dataset:{revealExpires:iso(stamp+60_000)},closest:()=>revealSection});
  const revealSection = removable({querySelector:()=>otherUpcoming ? {} : reveal.removed ? null : reveal});
  const actionNodes = (selector, global = false) => {
    const selectors = selector.split(',').map(value => value.trim());
    return [
      ...(selectors.includes('[data-offer-action]') ? [claim,instructions] : []),
      ...(selectors.includes('[data-access-instructions]') ? (global ? [accessNote,otherAccessNote] : [accessNote]) : []),
      ...(global && selectors.includes('[data-claim-guide]') ? [guide] : [])
    ].filter(element => !element.removed);
  };
  const offer = {dataset:{eventId:'offer'}, querySelectorAll:selector=>actionNodes(selector)};
  claim.dataset = {offerAction:'claim'};
  claim.closest = () => offer;
  const timer = {dataset:{countdown:iso(deadline)}, textContent:'', closest:()=>offer};
  const guides = {hidden:false, querySelector:()=>guide.removed ? null : guide};
  const document = {
    hidden:false, body:{dataset:{page}},
    querySelector(selector) {
      if (selector === 'meta[name="server-time"]') return serverTime === null ? null : {content:serverTime};
      if (selector === 'meta[name="next-change"]') return {content:boundary};
      if (selector === '[data-claim-guides]') return guides;
      return null;
    },
    querySelectorAll(selector) {
      if (selector === '[data-countdown]') return [timer];
      if (selector === '[data-live-status]') return liveStatus.removed ? [] : [liveStatus];
      if (selector === '[data-review-expires]') return review.removed ? [] : [review];
      if (selector === '[data-reveal-expires]') return reveal.removed ? [] : [reveal];
      if (selector === '[data-claim-guide]') return guide.removed ? [] : [guide];
      return actionNodes(selector, true);
    },
    addEventListener:(type,listener)=>{listeners[type] = listener;}
  };
  class BrowserDate extends Date {
    constructor(...args) {super(...(args.length ? args : [wall]));}
    static now() {return wall;}
  }
  runInNewContext(script, {
    Date:BrowserDate, document, navigator:{doNotTrack,globalPrivacyControl,
      sendBeacon:(url,body)=>{beacons.push({url,...JSON.parse(body)});}},
    location:{pathname,reload:()=>{reloads++;}},
    history:{
      get state() {
        if (historyError === 'read') throw new Error('History state unavailable');
        return historyEntry.state;
      },
      replaceState(state) {
        if (historyError === 'write') throw new Error('History replacement unavailable');
        historyEntry.state = structuredClone(state);
      }
    },
    performance:{now:()=>monotonic,getEntriesByType:()=>responseStart == null ? [] : [{responseStart,type:navigationType}]},
    window:{addEventListener:(type,listener)=>{windowListeners[type] = listener;}},
    setInterval:callback=>{interval = callback;}
  });
  return {claim,instructions,accessNote,otherAccessNote,guide,guides,timer,document,review,liveStatus,reveal,revealSection,beacons,historyEntry,
    get reloads() {return reloads;},
    advance(ms) {wall += ms; monotonic += ms;},
    moveWall(ms) {wall += ms;},
    tick:()=>interval(),
    activate(type = 'click', isOffer = true) {
      const event = {type,button:type === 'auxclick' ? 1 : 0,target:{closest:()=>isOffer ? claim : null},
        defaultPrevented:false,preventDefault() {this.defaultPrevented = true;}};
      listeners[type]?.(event);
      return event;
    },
    visible() {document.hidden = false; listeners.visibilitychange();},
    pageshow:persisted=>windowListeners.pageshow({persisted})
  };
}

test('server-aligned countdowns ignore initial system clock skew in both directions', () => {
  for (const skew of [-48 * hour, -2 * hour, 0, 2 * hour, 48 * hour]) {
    const page = browser({skew});
    assert.equal(page.reloads, 0, String(skew));
    assert.equal(page.timer.textContent, '1h 0m left');
    assert.equal(page.claim.removed, false);
    assert.equal(page.accessNote.removed, false);
    page.advance(15 * 60_000); page.tick();
    assert.equal(page.timer.textContent, '45m left');
    assert.equal(page.reloads, 0);
    assert.equal(page.accessNote.removed, false);
  }
});

test('navigation timing includes delayed script execution without mistaking it for clock drift', () => {
  const page = browser({monotonicStart:21_000, responseStart:1000,
    deadline:stamp + 60_000, boundary:iso(stamp + 60_000)});
  assert.equal(page.timer.textContent, '1m left');
  assert.equal(page.reloads, 0);
  page.advance(40_000); page.tick();
  assert.equal(page.timer.textContent, 'Ended');
  assert.equal(page.reloads, 1);
  assert.equal(page.claim.removed, true);
  assert.equal(page.instructions.removed, true);
  assert.equal(page.accessNote.removed, true);
  assert.equal(page.guide.removed, true);
  assert.equal(page.guides.hidden, true);
  page.tick(); assert.equal(page.reloads, 1);
});

test('a verification or source boundary withdraws old actions while the server page reloads', () => {
  const page = browser({boundary:iso(stamp + 60_000)});
  page.advance(59_999); page.tick();
  assert.equal(page.reloads, 0); assert.equal(page.claim.removed, false);
  assert.equal(page.accessNote.removed, false); assert.equal(page.otherAccessNote.removed, false);
  page.advance(1); page.tick();
  assert.equal(page.reloads, 1); assert.equal(page.claim.removed, true);
  assert.equal(page.accessNote.removed, true); assert.equal(page.otherAccessNote.removed, true);
  assert.equal(page.guide.removed, true); assert.equal(page.guides.hidden, true);
  assert.notEqual(page.timer.textContent, 'Ended');
});

test('an offer deadline removes only its access instructions before any global reload', () => {
  const page = browser({deadline:stamp + 60_000, boundary:iso(stamp + hour)});
  page.advance(59_999); page.tick();
  assert.equal(page.claim.removed, false); assert.equal(page.accessNote.removed, false);
  page.advance(1); page.tick();
  assert.equal(page.timer.textContent, 'Ended');
  assert.equal(page.claim.removed, true); assert.equal(page.instructions.removed, true);
  assert.equal(page.accessNote.removed, true);
  assert.equal(page.otherAccessNote.removed, false, 'another offer retains its own access instructions');
  assert.equal(page.reloads, 0);
});

test('expired review numbers are removed without withdrawing a still-valid giveaway',()=>{
  const page=browser({skew:48*hour});
  assert.equal(page.review.removed,false);
  page.advance(60_000);page.tick();
  assert.equal(page.review.removed,true);assert.equal(page.claim.removed,false);
  assert.equal(page.accessNote.removed,false);
  assert.equal(page.reloads,0);
});

test('archive pages refresh timed classifications and withdraw old live-status lists while loading',()=>{
  for(const restore of [page=>page.tick(),page=>page.visible(),page=>page.pageshow(true)]) {
    const page=browser({page:'archive',boundary:iso(stamp+60_000),skew:48*hour});
    assert.equal(page.reloads,0);assert.equal(page.liveStatus.removed,false);
    page.advance(60_000);restore(page);
    assert.equal(page.reloads,1);assert.equal(page.liveStatus.removed,true);
    page.tick();assert.equal(page.reloads,1);
  }
});

test('expired reveal rows leave other announcements and current claims intact',()=>{
  for(const otherUpcoming of [false,true]) {
    const page=browser({page:'tracker',boundary:'',otherUpcoming});
    page.advance(60_000);page.tick();
    assert.equal(page.reveal.removed,true);
    assert.equal(page.revealSection.removed,!otherUpcoming);
    assert.equal(page.claim.removed,false);assert.equal(page.reloads,0);
    assert.equal(page.accessNote.removed,false);
  }
});

test('a wall clock correction requests one fresh page and cannot recreate the initial-skew loop', () => {
  for (const adjustment of [-2 * hour, 2 * hour]) {
    const page = browser(); page.moveWall(adjustment); page.tick();
    assert.equal(page.reloads, 1); assert.equal(page.claim.removed, true);
    assert.equal(page.accessNote.removed, true); assert.equal(page.otherAccessNote.removed, true);
    assert.equal(page.review.removed, true);
    assert.equal(page.reveal.removed, true);
    page.tick(); page.visible(); page.pageshow(true);
    assert.equal(page.reloads, 1);
    const freshPage = browser({skew:adjustment});
    assert.equal(freshPage.reloads, 0);
    assert.equal(freshPage.claim.removed, false);
    assert.equal(freshPage.accessNote.removed, false);
  }
});

test('visibility and restored-page events recover when a monotonic clock paused during sleep', () => {
  for (const restore of [page=>page.visible(), page=>page.pageshow(true)]) {
    const page = browser(); page.document.hidden = true;
    page.moveWall(hour); page.tick();
    assert.equal(page.reloads, 0);
    restore(page);
    assert.equal(page.reloads, 1); assert.equal(page.claim.removed, true);
    assert.equal(page.accessNote.removed, true);
    assert.equal(page.review.removed, true);
  }
  const activeClock = browser(); activeClock.document.hidden = true;
  activeClock.advance(hour); activeClock.visible();
  assert.equal(activeClock.reloads, 1);
  assert.equal(activeClock.timer.textContent, 'Ended');
});

test('missing or unusable navigation timing falls back to the script observation', () => {
  for (const responseStart of [null, 0, -1, 2000, NaN]) {
    const page = browser({responseStart, skew:2 * hour});
    assert.equal(page.reloads, 0); assert.equal(page.timer.textContent, '1h 0m left');
  }
});

test('standalone rendered pages without a valid server timestamp retain a local clock fallback', () => {
  for (const serverTime of [null, '', 'invalid']) {
    const page = browser({serverTime, boundary:''});
    assert.equal(page.reloads, 0); assert.equal(page.timer.textContent, '1h 0m left');
    page.advance(hour); page.tick();
    assert.equal(page.timer.textContent, 'Ended'); assert.equal(page.claim.removed, true);
    assert.equal(page.reloads, 0);
  }
});

test('an offer activated just before its boundary remains usable and keeps existing click privacy behavior', () => {
  for (const type of ['click','auxclick']) for (const privacy of [{doNotTrack:'0'}, {doNotTrack:'1'}, {doNotTrack:'0',globalPrivacyControl:true}]) {
    const page = browser({deadline:stamp+5000,boundary:iso(stamp+5000),...privacy});
    page.advance(4999);
    assert.equal(page.activate(type).defaultPrevented,false);
    assert.equal(page.claim.removed,false);
    assert.equal(page.reloads,0);
    const clicks = page.beacons.filter(signal=>signal.action === 'claim');
    const expected = type === 'click' && privacy.doNotTrack === '0' && !privacy.globalPrivacyControl ? 1 : 0;
    assert.equal(clicks.length,expected);
    if (expected) assert.deepEqual(clicks[0],{url:'/signals',action:'claim',path:'/game/example/',offerId:'offer'});
  }
});

test('expired claim activations are cancelled between interval ticks at the exact deadline and afterward', () => {
  for (const type of ['click','auxclick']) for (const offset of [0,1,9999]) for (const location of ['tracker','game']) {
    const page = browser({page:location,deadline:stamp+5000,boundary:iso(stamp+5000),doNotTrack:'0'});
    page.advance(5000+offset);
    assert.equal(page.claim.removed,false,'no interval tick has run');
    assert.equal(page.activate(type).defaultPrevented,true);
    assert.equal(page.claim.removed,true);
    assert.equal(page.guide.removed,true);
    assert.equal(page.timer.textContent,'Ended');
    assert.equal(page.reloads,1);
    assert.equal(page.beacons.filter(signal=>signal.action === 'claim').length,0);
    page.activate(type);page.tick();
    assert.equal(page.reloads,1,'a pending reload is not restarted');
  }
});

test('click-time checks also withdraw claims when verification expires before the game deadline', () => {
  for (const type of ['click','auxclick']) for (const skew of [-48*hour,0,48*hour]) {
    const page = browser({boundary:iso(stamp+5000),skew,doNotTrack:'0'});
    page.advance(5000);
    assert.equal(page.activate(type).defaultPrevented,true);
    assert.equal(page.claim.removed,true);
    assert.equal(page.guide.removed,true);
    assert.notEqual(page.timer.textContent,'Ended');
    assert.equal(page.reloads,1);
    assert.equal(page.beacons.filter(signal=>signal.action === 'claim').length,0);
  }
});

test('a sleep-related clock gap blocks the action before navigation or its click signal', () => {
  for (const type of ['click','auxclick']) {
    const page = browser({doNotTrack:'0'});
    page.moveWall(hour);
    assert.equal(page.activate(type).defaultPrevented,true);
    assert.equal(page.reloads,1);
    assert.equal(page.claim.removed,true);
    assert.equal(page.review.removed,true);
    assert.equal(page.beacons.filter(signal=>signal.action === 'claim').length,0);
  }
});

test('a claim removed by its own timer cannot navigate even without a usable global boundary', () => {
  for (const type of ['click','auxclick']) {
    const page = browser({deadline:stamp+5000,boundary:'',doNotTrack:'0'});
    page.advance(5000);
    assert.equal(page.activate(type).defaultPrevented,true);
    assert.equal(page.claim.removed,true);
    assert.equal(page.otherAccessNote.removed,false);
    assert.equal(page.reloads,0);
    assert.equal(page.beacons.filter(signal=>signal.action === 'claim').length,0);
  }
});

test('ordinary navigation links do not run offer activation checks', () => {
  for (const type of ['click','auxclick']) {
    const page = browser({boundary:iso(stamp+5000),doNotTrack:'0'});
    page.advance(5000);
    assert.equal(page.activate(type,false).defaultPrevented,false);
    assert.equal(page.reloads,0);
    assert.equal(page.claim.removed,false);
    assert.equal(page.beacons.filter(signal=>signal.action === 'claim').length,0);
  }
});

test('ordinary navigation and unmarked manual reloads still record a page view', () => {
  for (const page of ['tracker', 'game', 'archive']) for (const navigationType of ['navigate', 'reload', 'back_forward']) {
    const view = browser({page,navigationType,doNotTrack:'0'});
    assert.deepEqual(view.beacons.map(signal=>signal.action), [page + '_view']);
    assert.equal(view.historyEntry.state, null);
  }
});

test('automatic reload skips one page view, clears only its marker and preserves claim tracking', () => {
  const preserved = {custom:'existing state', dropweekArchiveSearch:{path:'/archive/',query:'bread'}};
  const historyEntry = {state:structuredClone(preserved)};
  const first = browser({doNotTrack:'0',historyEntry,boundary:iso(stamp+60_000)});
  assert.deepEqual(first.beacons.map(signal=>signal.action), ['game_view']);
  first.advance(60_000); first.tick();
  assert.equal(first.reloads, 1);
  assert.deepEqual(historyEntry.state.dropweekAutomaticReload, {path:'/game/example/',reload:true});
  const automatic = browser({doNotTrack:'0',historyEntry,navigationType:'reload'});
  assert.deepEqual(automatic.beacons, []);
  assert.deepEqual(historyEntry.state, preserved);
  assert.equal(automatic.activate().defaultPrevented, false);
  assert.deepEqual(automatic.beacons.map(signal=>signal.action), ['claim']);
  const manual = browser({doNotTrack:'0',historyEntry,navigationType:'reload'});
  assert.deepEqual(manual.beacons.map(signal=>signal.action), ['game_view']);
  assert.deepEqual(historyEntry.state, preserved);
});

test('a reload marker cannot suppress a different path or an ordinary navigation', () => {
  for (const overrides of [{pathname:'/game/other/',navigationType:'reload'},
    {navigationType:'navigate'}, {navigationType:'back_forward'}]) {
    const historyEntry = {state:{dropweekAutomaticReload:{path:'/game/example/',reload:true}}};
    const page = browser({doNotTrack:'0',historyEntry,...overrides});
    assert.deepEqual(page.beacons.map(signal=>signal.action), ['game_view']);
    assert.equal(Object.hasOwn(historyEntry.state,'dropweekAutomaticReload'), false);
  }
});

test('unusable reload markers are consumed without suppressing ordinary page views', () => {
  for (const marker of [null, {}, {path:'/game/example/',reload:'true'}, {path:'/game/example/',reload:false}]) {
    const historyEntry = {state:{dropweekAutomaticReload:marker}};
    const page = browser({doNotTrack:'0',historyEntry,navigationType:'reload'});
    assert.deepEqual(page.beacons.map(signal=>signal.action), ['game_view']);
    assert.equal(Object.hasOwn(historyEntry.state,'dropweekAutomaticReload'), false);
  }
  const historyEntry = {state:{dropweekAutomaticReload:{path:'/game/example/',reload:true}}};
  const noTiming = browser({doNotTrack:'0',historyEntry,navigationType:'reload',responseStart:null});
  assert.deepEqual(noTiming.beacons.map(signal=>signal.action), ['game_view']);
  assert.equal(Object.hasOwn(historyEntry.state,'dropweekAutomaticReload'), false);
});

test('history read or write failures never prevent refresh or permanently suppress analytics', () => {
  for (const historyError of ['read', 'write']) {
    const historyEntry = {state:{dropweekAutomaticReload:{path:'/game/example/',reload:true}}};
    const page = browser({doNotTrack:'0',historyEntry,historyError,navigationType:'reload',boundary:iso(stamp+60_000)});
    assert.deepEqual(page.beacons.map(signal=>signal.action), ['game_view']);
    assert.equal(page.activate().defaultPrevented, false);
    assert.deepEqual(page.beacons.map(signal=>signal.action), ['game_view', 'claim']);
    page.advance(60_000); page.tick();
    assert.equal(page.reloads, 1);
    assert.equal(page.claim.removed, true);
    page.tick(); assert.equal(page.reloads, 1);
  }
});

test('an immediately stale reloaded document preserves its new marker for the next document', () => {
  const historyEntry = {state:{dropweekAutomaticReload:{path:'/game/example/',reload:true}}};
  const stale = browser({doNotTrack:'0',historyEntry,navigationType:'reload',boundary:iso(stamp-1)});
  assert.equal(stale.reloads, 1);
  assert.deepEqual(stale.beacons, []);
  assert.deepEqual(historyEntry.state.dropweekAutomaticReload, {path:'/game/example/',reload:true});
  const fresh = browser({doNotTrack:'0',historyEntry,navigationType:'reload'});
  assert.equal(fresh.reloads, 0);
  assert.deepEqual(fresh.beacons, []);
  assert.equal(Object.hasOwn(historyEntry.state,'dropweekAutomaticReload'), false);
});
