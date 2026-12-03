import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const script = readFileSync('public/app.js','utf8');
function archive(initialValue = '', {state = null, historyUnavailable = false, boundary = null,
  titles = ['Bread and Fred','Asleep: Act 1','PAYDAY 3']} = {}) {
  const tasks = [], windowListeners = {}, inputListeners = {};
  let reloads = 0;
  const history = {get state() {if(historyUnavailable) throw new Error('History unavailable');return state;},
    replaceState(value) {if(historyUnavailable) throw new Error('History unavailable');state=value;}};
  const location = {pathname:'/archive/',search:'?type=trial&store=steam',reload:()=>{reloads++;}};
  const rows = titles.map(title=>({dataset:{title},hidden:false}));
  const count = {textContent:rows.length}, empty = {hidden:true};
  const search = {value:initialValue,addEventListener:(type,callback)=>{inputListeners[type]=callback;}};
  const document = {body:{dataset:{page:'archive'}},addEventListener(){},
    querySelector(selector) {return {'[data-archive-search]':search,'[data-archive-count]':count,'[data-no-results]':empty,
      'meta[name="next-change"]':boundary ? {content:boundary} : null}[selector] || null;},
    querySelectorAll(selector) {return selector === '[data-archive-row]' ? rows : [];}};
  runInNewContext(script,{document,history,location,navigator:{doNotTrack:'1'},performance:{now:()=>0,getEntriesByType:()=>[]},
    window:{addEventListener:(type,callback)=>{(windowListeners[type] ??= []).push(callback);}},
    setInterval(){},setTimeout:callback=>{tasks.push(callback);}});
  return {search,count,empty,
    get state() {return state;},get reloads() {return reloads;},
    leave() {windowListeners.pagehide.forEach(callback=>callback({}));},
    visible:()=>rows.filter(row=>!row.hidden).map(row=>row.dataset.title),
    input(value) {search.value=value;inputListeners.input();},
    restore(value,persisted) {
      windowListeners.pageshow.forEach(callback=>callback({persisted}));
      // Form values may be restored after pageshow, without dispatching input.
      search.value=value;
      while(tasks.length) tasks.shift()();
    }};
}

test('archive rows and count reflect an input value restored before the script runs',()=>{
  const page=archive('  BREAD  ');
  assert.deepEqual(page.visible(),['Bread and Fred']);
  assert.equal(page.count.textContent,1);
  assert.equal(page.empty.hidden,true);
  assert.equal(page.search.value,'  BREAD  ');
});

test('archive search matches titles despite omitted punctuation or repeated spaces and preserves the original text', () => {
  const asleep = 'Asleep: Act 1';
  const sturmovik = 'IL-2 Sturmovik: Battle of Stalingrad';
  const page = archive('', {titles: [asleep, sturmovik, 'PAYDAY 3']});
  const queries = ['Asleep Act 1', 'IL-2 Sturmovik Battle of Stalingrad', '  IL 2   Sturmovik  ', 'Battle Stalingrad'];
  const results = queries.map(query => {
    page.input(query);
    assert.equal(page.search.value, query);
    return page.visible();
  });
  assert.deepEqual(results, [[asleep], [sturmovik], [sturmovik], []]);
});

test('an ampersand in an archive search matches the word and in the displayed title', () => {
  const page = archive();
  page.input('Bread & Fred');
  assert.equal(page.search.value, 'Bread & Fred');
  assert.deepEqual(page.visible(), ['Bread and Fred']);
});

test('history navigation reapplies late-restored search values for new and cached documents',()=>{
  for(const persisted of [false,true]) {
    const page=archive();
    page.restore('bread',persisted);
    assert.deepEqual(page.visible(),['Bread and Fred']);
    assert.equal(page.count.textContent,1);
    assert.equal(page.empty.hidden,true);
    page.restore('missing game',persisted);
    assert.deepEqual(page.visible(),[]);
    assert.equal(page.count.textContent,0);
    assert.equal(page.empty.hidden,false);
    page.restore('',persisted);
    assert.equal(page.visible().length,3);
    assert.equal(page.count.textContent,3);
    assert.equal(page.empty.hidden,true);
  }
});

test('typing and clearing still update the restored results and empty state',()=>{
  const page=archive();
  page.restore('missing game',false);
  page.input('payday');
  assert.deepEqual(page.visible(),['PAYDAY 3']);
  assert.equal(page.count.textContent,1);
  assert.equal(page.empty.hidden,true);
  page.input(' ');
  assert.equal(page.visible().length,3);
  assert.equal(page.count.textContent,3);
  assert.equal(page.empty.hidden,true);
});

test('leaving and automatic refresh preserve searches only in their matching history entry',()=>{
  const first=archive('',{state:{otherFeature:'retained'}});
  first.input('bread');first.leave();
  assert.equal(first.state.otherFeature,'retained');
  const returned=archive('',{state:first.state});
  assert.equal(returned.search.value,'bread');
  assert.deepEqual(returned.visible(),['Bread and Fred']);
  returned.restore('',false);
  assert.equal(returned.search.value,'bread');
  const immediatelyExpired=archive('',{state:first.state,boundary:new Date(Date.now()-60_000).toISOString()});
  assert.equal(immediatelyExpired.reloads,1);
  assert.equal(immediatelyExpired.state.dropweekArchiveSearch.query,'bread');
  returned.input('');returned.leave();
  const cleared=archive('bread',{state:returned.state});
  assert.equal(cleared.search.value,'');assert.equal(cleared.visible().length,3);
  const wrongPage=archive('',{state:{dropweekArchiveSearch:{path:'/archive/?store=epic',query:'bread'}}});
  assert.equal(wrongPage.search.value,'');assert.equal(wrongPage.visible().length,3);
  const expired=archive('payday',{boundary:new Date(Date.now()-60_000).toISOString()});
  assert.equal(expired.reloads,1);assert.equal(expired.state.dropweekArchiveSearch.query,'payday');
  const refreshed=archive('',{state:expired.state});
  assert.deepEqual(refreshed.visible(),['PAYDAY 3']);
});

test('unavailable history state does not prevent filtering or browser-native input restoration',()=>{
  const page=archive('',{historyUnavailable:true});
  page.input('bread');page.leave();
  assert.deepEqual(page.visible(),['Bread and Fred']);
  page.restore('payday',false);
  assert.deepEqual(page.visible(),['PAYDAY 3']);
});
